// Apart from lib/languages.js, so that pages that only name a language do not download the editor
export const languageName = (lang) => ({ Cpp: "C++" })[lang] ?? lang;
export const extensionOf = (lang) => ({ C: "c", Cpp: "cpp", Java: "java", Python: "py" })[lang] ?? "txt";
