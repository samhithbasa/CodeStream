/**
 * Which class of a Java program holds main, and what its file has to be called: Java wants the
 * name of the public class there. A program may have any number of classes, in any order.
 */
function javaClasses(code) {
    // Words in comments and texts are not code
    const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, ' ');
    const found = [];
    let depth = 0;
    for (const m of bare.matchAll(/[{}]|\b(public\s+)?(?:(?:abstract|final|sealed|non-sealed|strictfp)\s+)*(?:class|interface|enum|record)\s+(\w+)|\bstatic\s+(?:final\s+)?void\s+main\s*\(/g)) {
        if (m[0] === '{') depth += 1;
        else if (m[0] === '}') depth -= 1;
        else if (m[2]) { if (depth === 0) found.push({ name: m[2], open: Boolean(m[1]) }); }
        else if (depth === 1 && found.length) found.at(-1).main = true;
    }
    const main = (found.find((c) => c.main) || found[0])?.name || 'Main';
    return { main, file: found.find((c) => c.open)?.name || main };
}
module.exports = { javaClasses };
