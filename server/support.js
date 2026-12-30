// The contact form, and the tickets the admin sees
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const mail = require('./mail');
const limits = require('./limits');
const { guarded, isEmail } = require('./helpers');
const { authenticateAdmin } = require('./session');

const tickets = () => getDb().collection('contactSubmissions');
const LONGEST = { name: 80, email: 200, subject: 200, message: 5000 };

function routes(app) {
    app.post('/api/contact', limits.contact, guarded(async (req, res) => {
        const form = {};
        for (const [field, most] of Object.entries(LONGEST)) {
            const text = typeof req.body[field] === 'string' ? req.body[field].trim() : '';
            if (!text) return res.status(400).json({ error: 'All fields are required' });
            if (text.length > most) return res.status(400).json({ error: `The ${field} is too long. Up to ${most} letters are possible.` });
            form[field] = text;
        }
        if (!isEmail(form.email)) return res.status(400).json({ error: 'Please enter a valid email address' });

        const ticketId = `TKT-${Date.now().toString(36).toUpperCase()}`;
        await tickets().insertOne({ ...form, status: 'open', createdAt: new Date(), ticketId });
        await mail.sendQuietly('contact-email', { to: form.email, name: form.name, subject: form.subject, message: form.message, ticketId });
        return res.json({ success: true, message: 'Message received successfully', ticketId });
    }, 'Your message could not be saved. Please try again later.'));

    app.get('/api/admin/tickets', authenticateAdmin, guarded(async (req, res) => {
        res.json(await tickets().find().sort({ createdAt: -1 }).toArray());
    }, 'Failed to fetch tickets'));

    /** The ticket in the address, or null after the refusal has been sent */
    const ticketOf = async (req, res) => {
        const ticket = ObjectId.isValid(req.params.id) && await tickets().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket) res.status(404).json({ error: 'Ticket not found' });
        return ticket || null;
    };

    app.put('/api/admin/tickets/:id', authenticateAdmin, guarded(async (req, res) => {
        const { status, resolutionNotes } = req.body;
        if (!['open', 'in-progress', 'resolved'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
        const ticket = await ticketOf(req, res);
        if (!ticket) return undefined;
        const notes = typeof resolutionNotes === 'string' ? { resolutionNotes: resolutionNotes.slice(0, 2000) } : {};
        await tickets().updateOne({ _id: ticket._id }, { $set: { status, updatedAt: new Date(), ...notes } });
        if (status !== 'open') {
            mail.sendQuietly('ticket-update-email', {
                to: ticket.email, name: ticket.name, ticketId: ticket.ticketId, subject: ticket.subject, status,
                resolutionNotes: notes.resolutionNotes || ticket.resolutionNotes || null
            });
        }
        return res.json({ success: true, message: 'Ticket updated' });
    }, 'Failed to update ticket'));

    app.delete('/api/admin/tickets/:id', authenticateAdmin, guarded(async (req, res) => {
        const ticket = await ticketOf(req, res);
        if (!ticket) return;
        await tickets().deleteOne({ _id: ticket._id });
        res.json({ success: true, message: 'Ticket deleted successfully' });
    }, 'Failed to delete ticket'));
}

module.exports = { routes };
