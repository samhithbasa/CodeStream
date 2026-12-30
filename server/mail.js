// Emails are written and sent by the Python service (email_service.py)
const SERVICE = () => process.env.PYTHON_EMAIL_SERVICE_URL || 'http://localhost:5001';

/** Hands one email to the service. Throws when it did not take it. */
async function send(kind, letter) {
    const answer = await fetch(`${SERVICE()}/send-${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(letter),
        signal: AbortSignal.timeout(30000)
    });
    if (!answer.ok) throw new Error(`The email service answered ${answer.status}`);
    return answer.json();
}

/** The same where the visitor does not have to wait for it, or be told */
const sendQuietly = (kind, letter) => send(kind, letter).then(() => true, (error) => (console.error(`Email "${kind}" was not sent: ${error.message}`), false));

module.exports = { send, sendQuietly };
