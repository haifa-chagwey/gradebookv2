import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const projectFile = path.join(projectRoot, 'Gradebook.csproj');
const sdkCheck = spawnSync('dotnet', ['--list-sdks'], { encoding: 'utf8' });
if (sdkCheck.status !== 0 || !sdkCheck.stdout.trim()) {
  throw new Error('The .NET SDK is required to run this API smoke test.');
}

const dataDirectory = await mkdtemp(path.join(os.tmpdir(), 'gradebook-smoke-'));
const dataPath = path.join(dataDirectory, 'gradebook.json');
const portServer = createServer();
await new Promise((resolve, reject) => {
  portServer.once('error', reject);
  portServer.listen(0, '127.0.0.1', resolve);
});
const address = portServer.address();
if (!address || typeof address === 'string') throw new Error('Could not allocate a local API test port.');
const baseUrl = `http://127.0.0.1:${address.port}`;
await new Promise((resolve, reject) => portServer.close((error) => error ? reject(error) : resolve()));

let serverProcess;

function startServer() {
  const child = spawn('dotnet', ['run', '--no-launch-profile', '--project', projectFile, '--urls', baseUrl], {
    cwd: projectRoot,
    env: { ...process.env, GRADEBOOK_DATA_PATH: dataPath, ASPNETCORE_ENVIRONMENT: 'Development' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.output = '';
  child.stdout.on('data', (chunk) => { child.output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { child.output += chunk.toString(); });
  return child;
}

async function waitForServer(child) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`The API exited before becoming ready.\n${child.output}`);
    try {
      const response = await fetch(`${baseUrl}/api/gradebook`);
      if (response.ok) return;
    } catch {
      // The application is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`The API did not become ready in time.\n${child.output}`);
}

async function stopServer() {
  const child = serverProcess;
  if (!child) return;
  serverProcess = undefined;
  if (process.platform === 'win32' && child.pid) {
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.once('error', resolve);
      killer.once('exit', resolve);
    });
  } else {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  }
}

async function request(url, options) {
  const response = await fetch(`${baseUrl}${url}`, {
    ...options,
    headers: options?.body ? { 'Content-Type': 'application/json' } : undefined
  });
  const text = await response.text();
  return { response, body: text ? JSON.parse(text) : null };
}

async function gradebook() {
  const { response, body } = await request('/api/gradebook');
  assert.equal(response.status, 200);
  return body;
}

try {
  serverProcess = startServer();
  await waitForServer(serverProcess);
  assert.deepEqual(await gradebook(), { students: [], assignments: [], grades: [] });

  const studentAResponse = await request('/api/students', {
    method: 'POST', body: JSON.stringify({ name: '  Alex Morgan  ', email: 'alex@example.com' })
  });
  assert.equal(studentAResponse.response.status, 200);
  const studentA = studentAResponse.body;
  assert.equal(studentA.name, 'Alex Morgan');

  const studentBResponse = await request('/api/students', {
    method: 'POST', body: JSON.stringify({ name: 'Sam Lee', email: 'sam@example.com' })
  });
  assert.equal(studentBResponse.response.status, 200);
  const studentB = studentBResponse.body;

  const assignmentAResponse = await request('/api/assignments', {
    method: 'POST', body: JSON.stringify({ title: 'Quiz', maxPoints: 20, dueDate: '2026-12-01' })
  });
  assert.equal(assignmentAResponse.response.status, 200);
  const assignmentA = assignmentAResponse.body;
  assert.equal(assignmentA.dueDate, '2026-12-01');

  const assignmentBResponse = await request('/api/assignments', {
    method: 'POST', body: JSON.stringify({ title: 'Project', maxPoints: 10 })
  });
  assert.equal(assignmentBResponse.response.status, 200);
  const assignmentB = assignmentBResponse.body;
  assert.equal(assignmentB.dueDate, null);

  for (const points of [-1, 21]) {
    const invalidGrade = await request('/api/grades', {
      method: 'PUT', body: JSON.stringify({ studentId: studentA.id, assignmentId: assignmentA.id, points })
    });
    assert.equal(invalidGrade.response.status, 400, `Grade ${points} should be rejected.`);
  }

  const firstGrade = { studentId: studentA.id, assignmentId: assignmentA.id, points: 17 };
  const saveFirstGrade = await request('/api/grades', { method: 'PUT', body: JSON.stringify(firstGrade) });
  assert.equal(saveFirstGrade.response.status, 204);
  const secondGrade = { studentId: studentB.id, assignmentId: assignmentB.id, points: 8 };
  const saveSecondGrade = await request('/api/grades', { method: 'PUT', body: JSON.stringify(secondGrade) });
  assert.equal(saveSecondGrade.response.status, 204);

  const clearGrade = await request('/api/grades', {
    method: 'PUT', body: JSON.stringify({ ...firstGrade, points: null })
  });
  assert.equal(clearGrade.response.status, 204);
  assert.equal((await gradebook()).grades.some((grade) => grade.studentId === studentA.id && grade.assignmentId === assignmentA.id), false);

  const restoreGrade = await request('/api/grades', { method: 'PUT', body: JSON.stringify(firstGrade) });
  assert.equal(restoreGrade.response.status, 204);

  await stopServer();
  serverProcess = startServer();
  await waitForServer(serverProcess);
  const persisted = await gradebook();
  assert.equal(persisted.students.length, 2);
  assert.equal(persisted.assignments.length, 2);
  assert.equal(persisted.grades.length, 2);

  const deleteAssignment = await request(`/api/assignments/${assignmentA.id}`, { method: 'DELETE' });
  assert.equal(deleteAssignment.response.status, 204);
  const afterAssignmentDelete = await gradebook();
  assert.equal(afterAssignmentDelete.assignments.some((item) => item.id === assignmentA.id), false);
  assert.equal(afterAssignmentDelete.grades.some((grade) => grade.assignmentId === assignmentA.id), false);
  assert.equal(afterAssignmentDelete.grades.length, 1);

  const deleteStudent = await request(`/api/students/${studentB.id}`, { method: 'DELETE' });
  assert.equal(deleteStudent.response.status, 204);
  const afterStudentDelete = await gradebook();
  assert.equal(afterStudentDelete.students.some((item) => item.id === studentB.id), false);
  assert.equal(afterStudentDelete.grades.some((grade) => grade.studentId === studentB.id), false);
  console.log('API smoke test passed: CRUD, grade validation/clearing, persistence, and cascade deletion.');
} finally {
  await stopServer();
  await rm(dataDirectory, { recursive: true, force: true });
}