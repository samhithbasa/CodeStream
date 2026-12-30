// Puts a small Java into runtime/java, for servers without one (Render). It holds what the code
// editor needs: the compiler and the everyday parts, without windows and tools.
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const VERSION = 21;
const PARTS = 'java.base,java.compiler,jdk.compiler,java.logging,java.management,java.net.http,java.sql,java.xml,java.prefs,java.naming,jdk.unsupported,jdk.zipfs,jdk.crypto.ec,jdk.charsets,jdk.localedata';
const target = path.join(__dirname, '..', 'runtime', 'java');
const run = (command, args) => {
    const { status, error } = spawnSync(command, args, { stdio: 'inherit' });
    if (status !== 0) throw new Error(`${path.basename(command)} did not work${error ? `: ${error.message}` : ''}`);
};

(async () => {
    if (os.platform() !== 'linux') return console.log('Java is only prepared on Linux; elsewhere the installed one is used');
    if (fs.existsSync(path.join(target, 'bin', 'javac'))) return console.log('Java is already here');
    const arch = os.arch() === 'arm64' ? 'aarch64' : 'x64';
    const list = await fetch(`https://api.adoptium.net/v3/assets/latest/${VERSION}/hotspot?architecture=${arch}&image_type=jdk&os=linux&vendor=eclipse`);
    if (!list.ok) throw new Error(`Adoptium answered ${list.status}`);
    const file = (await list.json())[0].binary.package;

    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'java-'));
    try {
        const answer = await fetch(file.link);
        if (!answer.ok) throw new Error(`Java could not be downloaded (${answer.status})`);
        // Straight to the disk: it is 200 MB, and the server may have only 512
        const print = crypto.createHash('sha256');
        await pipeline(Readable.fromWeb(answer.body), async function* (parts) {
            for await (const part of parts) {
                print.update(part);
                yield part;
            }
        }, fs.createWriteStream(path.join(work, 'jdk.tar.gz')));
        if (print.digest('hex') !== file.checksum) throw new Error('The download of Java is damaged');
        run('tar', ['-xzf', path.join(work, 'jdk.tar.gz'), '-C', work, '--strip-components=1']);
        fs.rmSync(target, { recursive: true, force: true });
        run(path.join(work, 'bin', 'jlink'), ['-J-Xmx300m', '--add-modules', PARTS, '--strip-debug', '--no-header-files', '--no-man-pages', '--include-locales=en', '--output', target]);
        run(path.join(target, 'bin', 'java'), ['-Xshare:dump', '-XX:+UseSerialGC']); // starts faster
        // The compiler remembers what it loaded for one ordinary program, which shortens its start
        const { LANGUAGES } = require('../server/languages');
        const sample = 'import java.util.*;\npublic class Main { record P(int a) {} public static void main(String[] args) { Scanner in = new Scanner(System.in); List<String> l = new ArrayList<>(); Map<String, Integer> m = new HashMap<>(); l.add("a"); l.stream().map(String::length).forEach(System.out::println); for (int i = 0; i < 3; i++) m.put("k" + i, i); System.out.printf("%s %d%n", m, l.size()); } }';
        const [javac, args] = LANGUAGES.Java.prepare(work, sample).compile;
        run(javac, [`-J-XX:ArchiveClassesAtExit=${path.join(target, 'javac.jsa')}`, ...args]);
    } finally {
        fs.rmSync(work, { recursive: true, force: true });
    }
    return console.log('Java is ready');
})().catch((error) => {
    console.warn(`WARNING: Java programs will not work here: ${error.message}`);
});
