// What a new app in the App studio starts with. Each one is complete and works as it is.
const page = (title) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`;
const MAIN = `import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./style.css";

createRoot(document.getElementById("root")).render(<App />);
`;
const clientPackage = `{
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  }
}
`;
const STYLE = `body {
  margin: 0;
  min-height: 100vh;
  font-family: system-ui, sans-serif;
  background: #f4f2f8;
  color: #101115;
}

main { max-width: 560px; margin: 0 auto; padding: 56px 20px; }
h1 { margin: 0 0 24px; font-size: 40px; }

form { display: flex; gap: 10px; margin-bottom: 24px; }
input {
  flex: 1;
  min-width: 0;
  padding: 12px 16px;
  border: 1px solid #9691b1;
  border-radius: 12px;
  font-size: 16px;
}
button {
  padding: 12px 22px;
  border: 0;
  border-radius: 12px;
  background: #c99d54;
  font-size: 16px;
  cursor: pointer;
}

ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 10px 10px 18px;
  border-radius: 12px;
  background: #fff;
}
li button { padding: 6px 12px; background: #eae6f4; font-size: 14px; }
.problem { color: #9b2c22; }
`;
const NOTES = `import { useEffect, useState } from "react";

export default function App() {
  const [notes, setNotes] = useState([]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");

  async function ask(path, options) {
    const answer = await fetch(path, options);
    if (!answer.ok) throw new Error("The server said " + answer.status);
    return answer.json();
  }

  useEffect(() => {
    ask("/api/notes").then(setNotes).catch((e) => setProblem(e.message));
  }, []);

  async function add(event) {
    event.preventDefault();
    if (!text.trim()) return;
    const note = await ask("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    setNotes([note, ...notes]);
    setText("");
  }

  async function remove(id) {
    await ask("/api/notes/" + id, { method: "DELETE" });
    setNotes(notes.filter((n) => n.id !== id));
  }

  return (
    <main>
      <h1>Notes</h1>
      <form onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note" aria-label="Note" />
        <button>Add</button>
      </form>
      {problem && <p className="problem">{problem}</p>}
      <ul>
        {notes.map((n) => (
          <li key={n.id}>
            {n.text}
            <button onClick={() => remove(n.id)}>Delete</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
`;
const client = (title, app) => ({ "client/index.html": page(title), "client/package.json": clientPackage, "client/src/main.jsx": MAIN, "client/src/App.jsx": app, "client/src/style.css": STYLE });

const NODE_API = `const express = require("express");
const { MongoClient, ObjectId } = require("mongodb");

// CodeStream gives every app its own database. Its address is in MONGODB_URI.
const mongo = new MongoClient(process.env.MONGODB_URI);
const notes = mongo.db().collection("notes");

const app = express();
app.use(express.json());

const shape = (n) => ({ id: n._id, text: n.text, at: n.at });

app.get("/api/notes", async (req, res) => {
  const all = await notes.find().sort({ at: -1 }).toArray();
  res.json(all.map(shape));
});

app.post("/api/notes", async (req, res) => {
  const text = String(req.body.text || "").trim();
  if (!text) return res.status(400).json({ error: "Please write something." });
  const note = { text, at: new Date() };
  await notes.insertOne(note);
  res.status(201).json(shape(note));
});

app.delete("/api/notes/:id", async (req, res) => {
  await notes.deleteOne({ _id: new ObjectId(req.params.id) });
  res.json({ done: true });
});

mongo.connect().then(() => {
  // CodeStream chooses the port
  app.listen(process.env.PORT, () => console.log("The server is running"));
});
`;
const nodePackage = `{
  "scripts": { "start": "node index.js" },
  "dependencies": {
    "express": "^5.1.0",
    "mongodb": "^6.15.0"
  }
}
`;
const PYTHON_API = `import os
from datetime import datetime, timezone

from bson import ObjectId
from flask import Flask, jsonify, request
from pymongo import MongoClient

# CodeStream gives every app its own database. Its address is in MONGODB_URI.
notes = MongoClient(os.environ["MONGODB_URI"]).get_default_database()["notes"]

app = Flask(__name__)


def shape(note):
    return {"id": str(note["_id"]), "text": note["text"], "at": note["at"].isoformat()}


@app.get("/api/notes")
def read():
    return jsonify([shape(n) for n in notes.find().sort("at", -1)])


@app.post("/api/notes")
def add():
    text = str((request.get_json(silent=True) or {}).get("text", "")).strip()
    if not text:
        return jsonify(error="Please write something."), 400
    note = {"text": text, "at": datetime.now(timezone.utc)}
    notes.insert_one(note)
    return jsonify(shape(note)), 201


@app.delete("/api/notes/<note_id>")
def remove(note_id):
    notes.delete_one({"_id": ObjectId(note_id)})
    return jsonify(done=True)


# CodeStream chooses the port
app.run(host="127.0.0.1", port=int(os.environ["PORT"]))
`;

export const TEMPLATES = [
  { id: "react", name: "React", about: "A page with React. No server needed.", parts: ["React"], open: "client/src/App.jsx", files: client("My React app", `import { useState } from "react";

export default function App() {
  const [clicks, setClicks] = useState(0);
  return (
    <main>
      <h1>Hello from React</h1>
      <p>Change this text. The page on the right follows.</p>
      <button onClick={() => setClicks(clicks + 1)}>Clicked {clicks} times</button>
    </main>
  );
}
`) },
  { id: "react-node", name: "React, Node and MongoDB", about: "A notes app: page, server and database.", parts: ["React", "Node", "MongoDB"], open: "client/src/App.jsx", files: { ...client("Notes", NOTES), "server/package.json": nodePackage, "server/index.js": NODE_API } },
  { id: "react-python", name: "React, Python and MongoDB", about: "The same notes app with Flask.", parts: ["React", "Python", "MongoDB"], open: "client/src/App.jsx", files: { ...client("Notes", NOTES), "server/requirements.txt": "flask\npymongo\n", "server/app.py": PYTHON_API } },
  { id: "node", name: "Node and MongoDB", about: "Only a server. It counts its visitors.", parts: ["Node", "MongoDB"], open: "server/index.js", files: { "server/package.json": nodePackage, "server/index.js": `const express = require("express");
const { MongoClient } = require("mongodb");

const mongo = new MongoClient(process.env.MONGODB_URI);
const counters = mongo.db().collection("counters");
const app = express();

app.get("/", async (req, res) => {
  const visits = await counters.findOneAndUpdate({ _id: "home" }, { $inc: { count: 1 } }, { upsert: true, returnDocument: "after" });
  res.send(\`<h1>Hello from Node</h1><p>This page was opened \${visits.count} times.</p>\`);
});

mongo.connect().then(() => app.listen(process.env.PORT, () => console.log("The server is running")));
` } },
  { id: "python", name: "Python and MongoDB", about: "Only a server, made with Flask.", parts: ["Python", "MongoDB"], open: "server/app.py", files: { "server/requirements.txt": "flask\npymongo\n", "server/app.py": `import os

from flask import Flask
from pymongo import MongoClient, ReturnDocument

counters = MongoClient(os.environ["MONGODB_URI"]).get_default_database()["counters"]
app = Flask(__name__)


@app.get("/")
def home():
    visits = counters.find_one_and_update({"_id": "home"}, {"$inc": {"count": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return f"<h1>Hello from Python</h1><p>This page was opened {visits['count']} times.</p>"


app.run(host="127.0.0.1", port=int(os.environ["PORT"]))
` } },
];
