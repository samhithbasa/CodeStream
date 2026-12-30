// How a program in each language is written to disk, compiled and started
const fs = require('fs');
const os = require('os');
const path = require('path');
const { javaClasses } = require('../javaClasses');

const win = os.platform() === 'win32';
const PYTHON = win ? 'python' : 'python3';

// Render has no Java of its own; scripts/prepare-java.js puts one here
const OWN_JAVA = path.join(__dirname, '..', 'runtime', 'java', 'bin');
const java = (name) => (fs.existsSync(path.join(OWN_JAVA, name)) ? path.join(OWN_JAVA, name) : name);
// Small and quick to start: the whole server has 512 MB
const LEAN = ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto', '-Xss1m'];
const REMEMBERED = path.join(OWN_JAVA, '..', 'javac.jsa');
const compiler = () => [...LEAN.map((o) => `-J${o}`), '-J-Xmx160m', ...(fs.existsSync(REMEMBERED) ? [`-J-XX:SharedArchiveFile=${REMEMBERED}`] : []), '-encoding', 'UTF-8'];

// Output appears at once, also when a line does not end. A file beside the program does it, so the
// program itself stays as it was written and its line numbers are right.
const FLUSH = '#include <stdio.h>\n__attribute__((constructor)) static void flush_at_once(void) { setvbuf(stdout, NULL, _IONBF, 0); }\n';

/** Programs without a class or a main method get them, so that beginners can run a few lines */
function completeJava(code) {
    const hasClass = /\bclass\s+\w+/.test(code);
    const hasMain = /\bstatic\s+(?:final\s+)?void\s+main\s*\(/.test(code);
    if (hasMain) return hasClass ? code : `public class Main {\n${code}\n}`;
    if (!hasClass) return `public class Main {\n    public static void main(String[] args) {\n${code}\n    }\n}`;

    // A class with methods but no main: call those that need nothing
    const name = code.match(/\bclass\s+(\w+)/)[1];
    const end = code.lastIndexOf('}');
    if (end < 0) return code;
    const main = `
    public static void main(String[] args) throws Exception {
        ${name} it = new ${name}();
        for (java.lang.reflect.Method m : ${name}.class.getDeclaredMethods()) {
            if (m.getParameterCount() != 0 || m.getReturnType() != void.class) continue;
            System.out.println("Calling method: " + m.getName());
            m.setAccessible(true);
            m.invoke(it);
        }
    }
`;
    return `${code.slice(0, end)}${main}${code.slice(end)}`;
}

const native = (compiler, file, flags) => ({
    prepare(dir, code) {
        const source = path.join(dir, file);
        const program = path.join(dir, 'program.exe');
        const flush = path.join(dir, 'flush_at_once.c');
        fs.writeFileSync(source, code);
        fs.writeFileSync(flush, FLUSH);
        return { compile: [compiler, [...flags, source, flush, '-o', program, '-lm']], run: [program, []], memory: true };
    },
    check: (dir, code) => {
        const source = path.join(dir, file);
        fs.writeFileSync(source, code);
        return [compiler, [...flags, '-fsyntax-only', source]];
    }
});

const LANGUAGES = {
    C: native('gcc', 'main.c', ['-include', 'stdio.h']),
    Cpp: native('g++', 'main.cpp', ['-std=gnu++17', '-include', 'cstdio']),
    Python: {
        prepare(dir, code) {
            const source = path.join(dir, 'main.py');
            fs.writeFileSync(source, code);
            return { run: [PYTHON, ['-u', source]], memory: true };
        },
        check(dir, code) {
            const source = path.join(dir, 'main.py');
            fs.writeFileSync(source, code);
            return [PYTHON, ['-m', 'py_compile', source]];
        }
    },
    Java: {
        prepare(dir, code) {
            const whole = completeJava(code);
            const { main, file } = javaClasses(whole);
            const source = path.join(dir, `${file}.java`);
            fs.writeFileSync(source, whole);
            return {
                compile: [java('javac'), [...compiler(), '-d', dir, source]],
                run: [java('java'), [...LEAN, '-Xmx96m', '-XX:MaxMetaspaceSize=64m', '-Dfile.encoding=UTF-8', '-cp', dir, main]]
            };
        },
        check(dir, code) {
            const source = path.join(dir, `${javaClasses(code).file}.java`);
            fs.writeFileSync(source, code);
            return [java('javac'), [...compiler(), '-Xlint', '-d', dir, source]];
        }
    }
};

/** Programs that read what the visitor types may wait for it; the others have nothing to wait for */
const reads = (code) => /\binput\s*\(|\bstdin\b|\bscanf\b|\bcin\b|\bgetline\b|\bgetchar\b|\bf?gets\b|\bScanner\b|System\s*\.\s*in\b|\breadline\b/.test(code);

module.exports = { LANGUAGES, reads, win };
