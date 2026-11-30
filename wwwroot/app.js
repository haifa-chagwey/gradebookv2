const $ = (selector) => document.querySelector(selector);
let data = { students: [], assignments: [], grades: [] };
let loaded = false;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const sameId = (a, b) => String(a) === String(b);
const initials = (name) => String(name).trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try {
      const body = await response.json();
      message = body.message || body.error || body.title || message;
    } catch (_) { /* The server may not return JSON on errors. */ }
    throw new Error(message);
  }
  if (response.status === 204 || (options.method && options.method !== 'GET')) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

function showStatus(message, error = false, retry = false) {
  const status = $('#status');
  status.classList.toggle('error', error);
  status.textContent = message;
  if (retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Try again';
    button.addEventListener('click', load);
    status.append(button);
  }
}

async function load() {
  showStatus('Loading your gradebook…');
  try {
    const result = await request('/api/gradebook');
    if (!result || !Array.isArray(result.students) || !Array.isArray(result.assignments) || !Array.isArray(result.grades)) throw new Error('The server returned an invalid gradebook.');
    data = result;
    loaded = true;
    render();
    showStatus('');
  } catch (error) {
    showStatus(`Could not load gradebook: ${error.message}`, true, true);
  }
}

function gradeFor(studentId, assignmentId) {
  return data.grades.find((grade) => sameId(grade.studentId, studentId) && sameId(grade.assignmentId, assignmentId) && grade.points != null);
}

function average(grades) {
  let points = 0;
  let maximum = 0;
  grades.forEach((grade) => {
    const assignment = data.assignments.find((item) => sameId(item.id, grade.assignmentId));
    if (assignment && Number(assignment.maxPoints) > 0 && grade.points != null && Number.isFinite(Number(grade.points))) {
      points += Number(grade.points);
      maximum += Number(assignment.maxPoints);
    }
  });
  return maximum ? `${Math.round(points / maximum * 100)}%` : '—';
}

function render() {
  const { students, assignments, grades } = data;
  const validGrades = grades.filter((grade) => grade.points != null && students.some((student) => sameId(student.id, grade.studentId)) && assignments.some((assignment) => sameId(assignment.id, grade.assignmentId)));
  $('#student-count').textContent = students.length;
  $('#assignment-count').textContent = assignments.length;
  $('#class-average').textContent = average(validGrades);
  $('#grade-count').textContent = `${validGrades.length} / ${students.length * assignments.length}`;
  $('#table-count').textContent = plural(students.length, 'student');
  const query = $('#search').value.trim().toLowerCase();
  const filtered = students.filter((student) => `${student.name} ${student.email}`.toLowerCase().includes(query));
  $('#table-head').innerHTML = `<tr><th scope="col">Student</th>${assignments.map((assignment) => `<th scope="col">${escapeHtml(assignment.title)}<span class="assignment-meta">${escapeHtml(assignment.maxPoints)} points</span></th>`).join('')}<th scope="col">Average</th></tr>`;
  $('#table-body').innerHTML = filtered.length ? filtered.map((student) => `<tr><td><div class="student-cell"><span class="student-avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><div><div class="student-name">${escapeHtml(student.name)}</div><span class="student-email">${escapeHtml(student.email)}</span></div></div></td>${assignments.map((assignment) => {
    const grade = gradeFor(student.id, assignment.id);
    return `<td><input class="grade-input" type="number" min="0" max="${escapeHtml(assignment.maxPoints)}" step="any" placeholder="—" value="${grade ? escapeHtml(grade.points) : ''}" data-student="${escapeHtml(student.id)}" data-assignment="${escapeHtml(assignment.id)}" aria-label="${escapeHtml(`${student.name}, ${assignment.title}, points out of ${assignment.maxPoints}`)}"></td>`;
  }).join('')}<td class="average">${average(validGrades.filter((grade) => sameId(grade.studentId, student.id)))}</td></tr>`).join('') : `<tr><td class="empty-cell" colspan="${assignments.length + 2}">${query ? 'No students match your search.' : 'No students yet. Add a student to get started.'}</td></tr>`;
  $('#table-summary').textContent = assignments.length ? `Showing ${plural(filtered.length, 'student')}` : 'Add an assignment to start entering grades.';
  $('#student-list').innerHTML = students.map((student) => `<div class="manage-item"><span class="student-avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><div class="item-text"><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.email)}</small></div><button class="delete" type="button" data-delete="students" data-id="${escapeHtml(student.id)}" aria-label="Remove ${escapeHtml(student.name)}">Remove</button></div>`).join('');
  $('#assignment-list').innerHTML = assignments.map((assignment) => `<div class="manage-item"><span class="student-avatar" aria-hidden="true">▤</span><div class="item-text"><strong>${escapeHtml(assignment.title)}</strong><small>${escapeHtml(assignment.maxPoints)} points${assignment.dueDate ? ` · Due ${escapeHtml(String(assignment.dueDate).slice(0, 10))}` : ''}</small></div><button class="delete" type="button" data-delete="assignments" data-id="${escapeHtml(assignment.id)}" aria-label="Remove ${escapeHtml(assignment.title)}">Remove</button></div>`).join('');
}

document.addEventListener('click', async (event) => {
  const open = event.target.closest('[data-open]');
  if (open) {
    const dialog = document.getElementById(open.dataset.open);
    dialog.querySelector('.form-error').textContent = '';
    dialog.showModal();
  }
  const close = event.target.closest('[data-close]');
  if (close) close.closest('dialog').close();
  const remove = event.target.closest('[data-delete]');
  if (remove) {
    const type = remove.dataset.delete;
    const item = data[type].find((entry) => sameId(entry.id, remove.dataset.id));
    if (!item || !confirm(`Remove ${type === 'students' ? item.name : item.title}? Associated grades may also be removed.`)) return;
    remove.disabled = true;
    try {
      await request(`/api/${type}/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      showStatus(`Could not remove ${type === 'students' ? 'student' : 'assignment'}: ${error.message}`, true);
      remove.disabled = false;
    }
  }
});

$('#search').addEventListener('input', () => { if (loaded) render(); });

document.querySelectorAll('dialog form').forEach((form) => {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const isStudent = form.id === 'student-form';
    const payload = isStudent ? { name: fields.get('name').trim(), email: fields.get('email').trim() } : { title: fields.get('title').trim(), maxPoints: Number(fields.get('maxPoints')), dueDate: fields.get('dueDate') };
    const errorBox = form.querySelector('.form-error');
    if (isStudent ? !payload.name || !payload.email : !payload.title || !Number.isFinite(payload.maxPoints) || payload.maxPoints <= 0) {
      errorBox.textContent = 'Please enter valid details in all fields.';
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    errorBox.textContent = '';
    try {
      await request(`/api/${isStudent ? 'students' : 'assignments'}`, { method: 'POST', body: JSON.stringify(payload) });
      form.reset();
      form.closest('dialog').close();
      await load();
    } catch (error) {
      errorBox.textContent = `Could not save: ${error.message}`;
    } finally {
      submit.disabled = false;
    }
  });
});

$('#table-body').addEventListener('keydown', (event) => {
  if (event.target.matches('.grade-input') && event.key === 'Enter') event.target.blur();
});

$('#table-body').addEventListener('change', async (event) => {
  const input = event.target;
  if (!input.matches('.grade-input')) return;
  const student = data.students.find((item) => sameId(item.id, input.dataset.student));
  const assignment = data.assignments.find((item) => sameId(item.id, input.dataset.assignment));
  if (!student || !assignment) return;
  const oldGrade = gradeFor(student.id, assignment.id);
  const points = input.value === '' ? null : Number(input.value);
  if (!input.validity.valid || (points !== null && (!Number.isFinite(points) || points < 0 || points > Number(assignment.maxPoints)))) {
    showStatus(`Enter a grade between 0 and ${assignment.maxPoints}, or clear the field.`, true);
    input.value = oldGrade ? oldGrade.points : '';
    return;
  }
  if ((oldGrade ? Number(oldGrade.points) : null) === points) return;
  input.disabled = true;
  try {
    await request('/api/grades', { method: 'PUT', body: JSON.stringify({ studentId: student.id, assignmentId: assignment.id, points }) });
    data.grades = data.grades.filter((grade) => !(sameId(grade.studentId, student.id) && sameId(grade.assignmentId, assignment.id)));
    if (points !== null) data.grades.push({ studentId: student.id, assignmentId: assignment.id, points });
    render();
    showStatus('Grade saved.');
  } catch (error) {
    input.value = oldGrade ? oldGrade.points : '';
    showStatus(`Could not save grade: ${error.message}`, true);
  } finally {
    input.disabled = false;
  }
});

load();