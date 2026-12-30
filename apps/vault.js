// Keys and database addresses of apps are stored encrypted (AES-256-GCM). The key is made from
// APPS_KEY, or from JWT_SECRET if there is none. Whoever has only the database cannot read them;
// the server can, because it has to hand them to the app when it starts.
const crypto = require('crypto');
const MARK = 'enc1:';
const keys = new Map();
const keyFrom = (secret) => {
    if (!keys.has(secret)) keys.set(secret, crypto.scryptSync(secret, 'codestream-apps', 32));
    return keys.get(secret);
};
const secrets = () => [process.env.APPS_KEY, process.env.JWT_SECRET].filter(Boolean);
const isSealed = (text) => String(text).startsWith(MARK);

/** `owner` is the id of the app: a value copied into another app cannot be opened there */
function seal(text, owner) {
    const [secret] = secrets();
    if (!secret) throw new Error('APPS_KEY is not set');
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv).setAAD(Buffer.from(owner));
    const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return MARK + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function unseal(text, owner) {
    if (!isSealed(text)) return String(text); // saved before values were encrypted
    const all = Buffer.from(String(text).slice(MARK.length), 'base64');
    for (const secret of secrets()) {
        try {
            const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), all.subarray(0, 12)).setAAD(Buffer.from(owner));
            d.setAuthTag(all.subarray(12, 28));
            return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString('utf8');
        } catch {
            /* sealed with the other key */
        }
    }
    throw Object.assign(new Error('The saved keys cannot be read any more, because the key of this server changed. Enter them again in Settings.'), { say: true });
}
module.exports = { seal, unseal, isSealed };
