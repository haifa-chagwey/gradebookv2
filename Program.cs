using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
var dataPath = Environment.GetEnvironmentVariable("GRADEBOOK_DATA_PATH");
var store = new GradebookStore(string.IsNullOrWhiteSpace(dataPath)
    ? Path.Combine(app.Environment.ContentRootPath, "data", "gradebook.json")
    : Path.GetFullPath(dataPath));

app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/api/gradebook", () => Results.Ok(store.Read()));

app.MapPost("/api/students", (StudentInput input) => store.AddStudent(input));
app.MapDelete("/api/students/{id:guid}", (Guid id) => store.DeleteStudent(id));
app.MapPost("/api/assignments", (AssignmentInput input) => store.AddAssignment(input));
app.MapDelete("/api/assignments/{id:guid}", (Guid id) => store.DeleteAssignment(id));
app.MapPut("/api/grades", (GradeInput input) => store.SetGrade(input));

app.Run();

record Student(Guid Id, string Name, string Email);
record Assignment(Guid Id, string Title, decimal MaxPoints, DateOnly? DueDate);
record Grade(Guid StudentId, Guid AssignmentId, decimal Points);
record StudentInput(string? Name, string? Email);
record AssignmentInput(string? Title, decimal MaxPoints, DateOnly? DueDate);
record GradeInput(Guid StudentId, Guid AssignmentId, decimal? Points);
class Gradebook
{
    public List<Student> Students { get; set; } = [];
    public List<Assignment> Assignments { get; set; } = [];
    public List<Grade> Grades { get; set; } = [];
}

class GradebookStore
{
    private readonly string path;
    private readonly object gate = new();
    private readonly JsonSerializerOptions json = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private readonly Gradebook data;

    public GradebookStore(string path)
    {
        this.path = path;
        data = File.Exists(path)
            ? JsonSerializer.Deserialize<Gradebook>(File.ReadAllText(path), json) ?? new Gradebook()
            : new Gradebook();
    }

    public Gradebook Read()
    {
        lock (gate)
            return new Gradebook { Students = [.. data.Students], Assignments = [.. data.Assignments], Grades = [.. data.Grades] };
    }

    public IResult AddStudent(StudentInput input)
    {
        var name = input.Name?.Trim();
        var email = input.Email?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100 || email.Length > 200)
            return Results.BadRequest(new { error = "Enter a student name (up to 100 characters) and an email up to 200 characters." });
        lock (gate)
        {
            var student = new Student(Guid.NewGuid(), name, email);
            data.Students.Add(student);
            Save();
            return Results.Ok(student);
        }
    }

    public IResult DeleteStudent(Guid id)
    {
        lock (gate)
        {
            if (data.Students.RemoveAll(s => s.Id == id) == 0) return Results.NotFound();
            data.Grades.RemoveAll(g => g.StudentId == id);
            Save();
            return Results.NoContent();
        }
    }

    public IResult AddAssignment(AssignmentInput input)
    {
        var title = input.Title?.Trim();
        if (string.IsNullOrWhiteSpace(title) || title.Length > 100 || input.MaxPoints <= 0 || input.MaxPoints > 1000000)
            return Results.BadRequest(new { error = "Enter an assignment title and maximum points greater than zero." });
        lock (gate)
        {
            var assignment = new Assignment(Guid.NewGuid(), title, input.MaxPoints, input.DueDate);
            data.Assignments.Add(assignment);
            Save();
            return Results.Ok(assignment);
        }
    }

    public IResult DeleteAssignment(Guid id)
    {
        lock (gate)
        {
            if (data.Assignments.RemoveAll(a => a.Id == id) == 0) return Results.NotFound();
            data.Grades.RemoveAll(g => g.AssignmentId == id);
            Save();
            return Results.NoContent();
        }
    }

    public IResult SetGrade(GradeInput input)
    {
        lock (gate)
        {
            var assignment = data.Assignments.Find(a => a.Id == input.AssignmentId);
            if (assignment is null || !data.Students.Exists(s => s.Id == input.StudentId)) return Results.NotFound();
            if (input.Points is < 0 || input.Points > assignment.MaxPoints)
                return Results.BadRequest(new { error = "Points must be between zero and the assignment maximum." });
            data.Grades.RemoveAll(g => g.StudentId == input.StudentId && g.AssignmentId == input.AssignmentId);
            if (input.Points is decimal points) data.Grades.Add(new Grade(input.StudentId, input.AssignmentId, points));
            Save();
            return Results.NoContent();
        }
    }

    private void Save()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temporaryPath = path + ".tmp";
        File.WriteAllText(temporaryPath, JsonSerializer.Serialize(data, json));
        File.Move(temporaryPath, path, true);
    }
}