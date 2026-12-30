// Downloads the packages that apps use most (runtime/), so that waking an app needs no installation
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const at = (...p) => path.join(__dirname, '..', 'runtime', ...p);
const win = process.platform === 'win32';
const run = (command, args, options) => spawnSync(command, args, { stdio: 'inherit', ...options }).status === 0;

if (!run(win ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: at('node'), shell: win, env: { ...process.env, RENDER: '' } })) {
    console.error('The Node packages for apps could not be installed');
    process.exit(1);
}
const python = win ? 'python' : 'python3';
const hasPip = () => spawnSync(python, ['-m', 'pip', '--version'], { stdio: 'ignore' }).status === 0;
const own = at('python', 'own-pip');
(async () => {
    if (!hasPip()) {
        // pip's own installer; there is a separate one for older versions of Python
        const version = String(spawnSync(python, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])']).stdout).trim();
        let answer = await fetch(`https://bootstrap.pypa.io/pip/${version}/get-pip.py`);
        if (!answer.ok) answer = await fetch('https://bootstrap.pypa.io/pip/get-pip.py');
        if (!answer.ok) throw new Error(`pip could not be downloaded (${answer.status})`);
        fs.mkdirSync(own, { recursive: true });
        fs.writeFileSync(path.join(own, 'get-pip.py'), await answer.text());
        if (!run(python, [path.join(own, 'get-pip.py'), '--quiet', '--target', own], { env: { ...process.env, PIP_BREAK_SYSTEM_PACKAGES: '1' } })) throw new Error('pip could not be installed');
    }
    const pip = fs.existsSync(path.join(own, 'pip')) ? [path.join(own, 'pip')] : ['-m', 'pip'];
    if (!run(python, [...pip, 'install', '--quiet', '--disable-pip-version-check', '--upgrade', '--target', at('python', 'lib'), '-r', at('python', 'requirements.txt')], { env: { ...process.env, PIP_BREAK_SYSTEM_PACKAGES: '1' } })) throw new Error('pip failed');
    console.log('The packages for apps are ready');
})().catch((error) => console.warn(`WARNING: Python apps will not work here: ${error.message}`));
