// [group, [[id, title, text], …]]. Say only what the site really does.
export const TOPICS = [
  ["First steps", [
    ["first-program", "Your first program", `<ol><li>Open the <a href="/editor">code editor</a>. A small example is already there.</li><li>Choose C, C++, Java or Python on the left.</li><li>Press <b>Run</b>, or Ctrl + Enter.</li><li>The result appears in the terminal on the right. If the program asks something, click into the terminal, type the answer and press Enter.</li></ol><p>You do not need an account to write and run programs.</p>`],
    ["account", "Create an account", `<ol><li>On the <a href="/login?mode=register">sign-up page</a>, type your email address and a password of at least 8 characters.</li><li>We send you a 6-digit code. It works for 5 minutes.</li><li>Type the code, and you are in.</li></ol><p>If no email arrives, look in the spam folder or ask for a new code.</p>`],
    ["google", "Sign in with Google", `<p>Press <b>Continue with Google</b> on the sign-in page and choose your account. We receive your name, email address and profile picture, and nothing else from Google.</p>`],
  ]],
  ["Code editor", [
    ["languages", "Languages", `<p>The code editor runs C, C++, Java and Python. For JavaScript, use the <a href="/frontend-editor">web playground</a>, where it runs in the page.</p><p>If you have not changed the example, choosing another language shows the example for that language. Your own code always stays.</p>`],
    ["terminal", "The terminal and input", `<p>The terminal shows what your program prints and takes what you type for it. It belongs to your program: it does not run shell commands.</p><ul><li>Press Enter to send a line.</li><li>Press <b>Stop</b>, or Ctrl + C in the terminal, to end a program that does not finish.</li></ul>`],
    ["save", "Save and find your programs", `<ol><li>Press <b>Save</b>, or Ctrl + S. A folder opens: type a name under it and press Enter. You need to be signed in.</li><li>Press <b>Saved</b> to see your folders. Click one to open it. The small buttons under it copy a link, rename or delete it.</li></ol><p>Saving again updates the same program. Your last draft is also kept in this browser.</p>`],
    ["share", "Share a program", `<ol><li>Save the program.</li><li>Press <b>Saved</b>, then the link button under its folder. The link is copied.</li></ol><p>Anyone with the link can read the program and open their own copy. They cannot change yours. The link shows the program as it was when you made the link.</p>`],
    ["keys", "Keyboard shortcuts", `<table><tbody><tr><th>Ctrl + Enter</th><td>Run, or reload the preview</td></tr><tr><th>Ctrl + S</th><td>Save</td></tr><tr><th>Ctrl + Z</th><td>Undo</td></tr><tr><th>Ctrl + F</th><td>Find in the code</td></tr><tr><th>Ctrl + D</th><td>Select the next same word</td></tr><tr><th>Ctrl + /</th><td>Turn a line into a comment</td></tr></tbody></table><p>On a Mac, use Cmd in place of Ctrl.</p>`],
    ["ai", "Ask AI", `<p>Press <b>Ask AI</b> in either editor. Your question is sent together with the code on your screen, so you can write “find the mistake” without pasting anything. You can attach a picture as well.</p><p><b>Use this code</b> puts an answer into the editor in place of what is there. Ctrl + Z brings your code back. Answers can be wrong, so run them before you rely on them.</p>`],
  ]],
  ["Web playground", [
    ["preview", "The live preview", `<p>The page on the right follows what you type. You can reload it, show it on the whole screen, or hide it. If a script fails, the message appears at the bottom of the preview.</p><p>Links between the pages of your project work in the preview too.</p>`],
    ["files", "More than one file", `<p>Press the plus sign to add a file. The ending decides what it is: .html, .css or .js. All styles and scripts of a project are used on each of its pages, so you do not have to link them.</p><p>Hold Ctrl and click a file name or a function in the code to go to it.</p>`],
    ["assets", "Images and fonts", `<p>Open the tab <b>Images and fonts</b> and drop your files there. You need to be signed in. Each file can have up to 10 MB, and you can upload ten at a time.</p><p>In the code, use the name of the file:</p><pre>&lt;img src="photo.png"&gt;</pre>`],
    ["publish", "Publish a page", `<p>Press <b>Publish</b>. A paper plane brings your page's own link, which anyone can open. Click the link to copy it. Publish again after a change and the same link shows the new version.</p><p>Projects that you only save can be opened by their link as well, so do not put secrets into them.</p>`],
  ]],
  ["When something is wrong", [
    ["compile", "The program does not compile", `<p>The terminal says in which line the compiler stopped. Often the cause is one line earlier: a missing semicolon, a bracket that is not closed, or a misspelled word.</p><p>In Java, use one public class with a <code>main</code> method.</p>`],
    ["stuck", "Nothing happens, or it never ends", `<ul><li>Your program may be waiting for input. Click into the terminal and type.</li><li>In C and C++, print a new line or use <code>fflush(stdout)</code> to see text at once.</li><li>A loop may never finish. Press <b>Stop</b> and look at its condition.</li></ul><p>The first visit after a quiet time can take up to a minute, because the server has to wake up.</p>`],
    ["login", "I cannot sign in", `<ul><li>If you created the account with Google, use the Google button.</li><li>If you forgot the password, press <b>Forgot your password?</b> on the sign-in page. The link we send works for one hour.</li><li>After many wrong attempts, signing in pauses for a while. Wait 15 minutes and try again.</li></ul>`],
  ]],
  ["Your account", [
    ["password", "Change your password", `<p>On the <a href="/login">sign-in page</a>, press <b>Forgot your password?</b> and type your email address. The link in the email lets you choose a new one.</p>`],
    ["delete", "Delete your account", `<p>Open <a href="/profile">your profile</a> and press <b>Delete account</b> at the bottom. Your programs, projects, files and shared links are deleted with it. This cannot be undone.</p>`],
  ]],
];
