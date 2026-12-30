# CodeStream IDE

[![Tests](https://github.com/samhithbasa/CodeStream/actions/workflows/test.yml/badge.svg)](https://github.com/samhithbasa/CodeStream/actions/workflows/test.yml)

Write, run and publish code in the browser. Nothing to install.

**Live:** https://codestream-94ss.onrender.com

## What it does

- **Code editor** for Python, C, C++ and Java, with a real terminal, error marks while typing, saving and share links
- **Web playground** for HTML, CSS and JavaScript, with a live preview and a public link for every project
- **App studio** for React apps with a Node.js or Python server and a MongoDB database of their own, published with one click
- **AI assistant** in every editor, which knows what runs there
- **A game** for waiting: it opens while an app wakes up, and when the internet is gone
- Accounts by email code or Google, support tickets, and an admin page

## Built with

| Part | With |
| --- | --- |
| Pages | React 19, Vite, CodeMirror 6, three.js, GSAP, Lenis |
| Server | Node.js 22, Express, WebSockets |
| Data | MongoDB |
| Email | a small Python service (`email_service.py`) |
| Assistant | models on Groq |

## Run it

You need Node.js 22 and MongoDB. To run programs, also Python 3, gcc/g++ and a Java JDK.

```bash
git clone https://github.com/samhithbasa/CodeStream.git
cd CodeStream
npm install
npm run build
npm start
```

It opens on http://localhost:3000. While working on the pages, `npm run dev` shows them on http://localhost:5180 with instant refresh and passes everything else to `npm start`.

Settings go into a file called `.env`. Never upload it.

| Setting | What it is |
| --- | --- |
| `MONGODB_URI` | Address of the database |
| `JWT_SECRET` | A long random text that signs the login keys |
| `APPS_KEY` | A long random text that protects the secrets of published apps |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | For the admin page |
| `ADMIN_EMAILS` | Accounts that are admins, separated by commas (optional) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URL` | Sign-in with Google (optional) |
| `PYTHON_EMAIL_SERVICE_URL` | Where the email service runs |
| `GROQ_API_KEYS` | For the assistant, separated by commas (optional) |
| `RUN_SECONDS` | How long a program without input may run (20) |

Without the email service, codes and reset links appear in the server's log on your own computer.

## Tests

```bash
npm test
```

They start the server with a database in memory and use it like a visitor: signing in, saving, sharing, running all four languages, stopping endless loops, and every limit. GitHub runs them on each push, with a real MongoDB, and builds the pages.

## Where things are

| Path | Contents |
| --- | --- |
| `Api.js` | Puts the server together |
| `server/session.js`, `accounts.js`, `google.js` | Login keys, accounts, Google |
| `server/limits.js` | How often something may be asked |
| `server/languages.js`, `runner.js`, `terminal.js` | Running programs, with their limits |
| `server/codes.js`, `projects.js` | Saved programs and web projects |
| `server/support.js`, `mail.js`, `site.js` | Tickets, emails, the pages |
| `apps/` | App studio: publishing, waking and stopping apps, their databases |
| `client/` | The pages (React) |
| `scripts/` | Prepares Java and the packages for apps on Render |
| `tests/` | The tests |

## Safety

- Visitors' programs see none of the server's settings. They are stopped after 20 seconds, or five minutes if they wait for input, and have limits for work, memory and output.
- Signing out ends the login key on the server. A new password ends all of them.
- Passwords are stored as bcrypt hashes, reset keys as SHA-256 prints.
- Published pages and apps run sandboxed, apart from CodeStream.

## Putting it online

On Render, create a web service from this repository with `npm install` as the build and `npm start` as the start command, and add the settings above. The build prepares the pages, the packages for apps, and Java. With Docker, use the `Dockerfile`.

## License

ISC
