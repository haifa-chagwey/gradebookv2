# Gradebook

A small instructor gradebook for tracking students, assignments, and scores. The API is built with .NET 11, and the standalone Angular client is built into `wwwroot/` and served by the .NET application. Data is saved locally in `data/gradebook.json`.

## Build and run

Install the .NET 11 SDK (or a newer SDK capable of targeting .NET 11) and Node.js 18.19.1 or newer. Build the client, then start the application:

```sh
cd client
npm ci
npm run build
cd ..
dotnet run
```

Open the address printed in the console. Add students and assignments, then enter scores in the gradebook. A blank score is ungraded; averages include only graded assignments and are calculated as total points earned divided by total possible points for those assignments. Assignment due dates are optional.

## API smoke test

With the .NET SDK installed, run the smoke test from the project root:

```sh
node tests/api-smoke.mjs
```

The test starts the API with a temporary `GRADEBOOK_DATA_PATH`, exercises creation, validation, grade clearing, persistence, and cascade deletion, then removes only its own temporary data.

To manually isolate application data, set `GRADEBOOK_DATA_PATH` to a JSON file path before starting the application. When unset, the default remains `data/gradebook.json`.

This application is intended for local, single-instructor use. It does not provide authentication or multi-user access control; do not expose it publicly or use it for sensitive student data without adding appropriate security and backup measures.# gradebookv2
