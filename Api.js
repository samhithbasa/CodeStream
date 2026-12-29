require('dotenv').config();
const express = require("express");
const { ObjectId } = require('mongodb');
const path = require("path");
const os = require('os');
const tempDir = path.join(os.tmpdir(), 'compilex_temp');
const compiler = require("compilex");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");
const { connect, getDb } = require('./db');
const store = require('./store');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const WebSocket = require('ws');
const { spawn } = require('child_process');
const wss = new WebSocket.Server({ noServer: true });
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { google } = require('googleapis');
const url = require('url');
const Groq = require("groq-sdk");

const app = express();
app.set('trust proxy', 1);

// The portfolio may show these public pages in a frame. Every other page,
// including login, profile and admin, can only be framed by CodeStream itself.
const PORTFOLIO_ORIGINS = (process.env.PORTFOLIO_ORIGINS ||
    'https://portfolio-one-drab-78.vercel.app http://localhost:5173').split(/[\s,]+/).filter(Boolean).join(' ');
const FRAMEABLE_PAGES = new Set(['/', '/editor', '/frontend-editor', '/features', '/features.html']);

// Security and Privacy Headers Middleware
app.use((req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const frameable = FRAMEABLE_PAGES.has(req.path);
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://unpkg.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src 'self' data: blob: https:; connect-src 'self' blob: ws: wss: https://accounts.google.com; frame-src 'self' https://accounts.google.com; object-src 'none'; worker-src 'self' blob:; child-src 'self' blob:; frame-ancestors 'self'" + (frameable ? ' ' + PORTFOLIO_ORIGINS : ''));
    // X-Frame-Options cannot name other sites, so frame-ancestors covers these pages
    if (!frameable) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
});

const PORT = process.env.PORT || 3000;

const ADMIN_EMAILS = [
    'samhith_basa@srmap.edu.in',
    'samhithbasa12@gmail.com'
];

// Middleware for parsing multipart/form-data (for asset uploads)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Initialize database connection first
let db;
let contactSubmissions;

async function initializeCollections() {
    try {
        await connect();
        db = getDb();
        contactSubmissions = db.collection('contactSubmissions');
        console.log("Database collections initialized");
    } catch (error) {
        console.error("Failed to initialize collections:", error);
        process.exit(1);
    }
}

if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
}

const options = {
    stats: true,
    tempDir: tempDir
};
compiler.init(options);

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// The pages are built from client/ into client/dist (npm run build). Built files carry a
// fingerprint in their name, so browsers may keep them for good.
const SITE = path.join(__dirname, 'client', 'dist');
const sitePage = path.join(SITE, 'index.html');
const sendSite = (res, status = 200) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.status(status).sendFile(sitePage);
};
app.use('/assets', (req, res, next) => {
    // Smaller copies made during the build
    if (/\.(js|css|glb)$/.test(req.path) && !req.path.includes('..') && /\bbr\b/.test(req.headers['accept-encoding'] || '') && fs.existsSync(path.join(SITE, 'assets', `${req.path}.br`))) {
        res.setHeader('Content-Type', req.path.endsWith('.js') ? 'text/javascript; charset=utf-8' : req.path.endsWith('.css') ? 'text/css; charset=utf-8' : 'model/gltf-binary');
        res.setHeader('Content-Encoding', 'br');
        req.url = req.url.replace(req.path, `${req.path}.br`);
    }
    res.setHeader('Vary', 'Accept-Encoding');
    next();
}, express.static(path.join(SITE, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.use(express.static(SITE, { index: false }));

// Addresses of the old pages, some of them in emails and bookmarks
const OLD_PAGES = {
    'landing': '/', 'code': '/editor', 'frontend-editor': '/frontend-editor', 'login': '/login', 'features': '/features', 'contact': '/contact',
    'help': '/help', 'privacy': '/privacy', 'terms': '/terms', 'profile': '/profile', 'reset-password': '/reset-password', 'reset-success': '/reset-success', 'admin-tickets': '/admin'
};
app.get('/:page.html', (req, res, next) => {
    const query = url.parse(req.url).search || '';
    if (req.params.page === 'register') return res.redirect(301, `/login?mode=register${query.replace('?', '&')}`);
    const now = OLD_PAGES[req.params.page];
    return now ? res.redirect(301, now + query) : next();
});

// Google OAuth2 client configuration
const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URL || "http://localhost:3000/auth/google/callback"
);

console.log("OAuth Config:", {
    redirectUrl: process.env.GOOGLE_REDIRECT_URL || "http://localhost:3000/auth/google/callback",
    clientId: process.env.GOOGLE_CLIENT_ID ? "Set" : "Not Set"
});

// Generate Google OAuth URL (optional state = redirect path after login, e.g. /code.html)
const getGoogleAuthURL = (state) => {
    return oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: [
            'https://www.googleapis.com/auth/userinfo.profile',
            'https://www.googleapis.com/auth/userinfo.email'
        ],
        state: state || ''
    });
};

async function startServer() {
    try {
        await initializeCollections();
        console.log("Database connected successfully");

        const server = app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });

        // Store the server reference for WebSocket upgrades
        app.server = server;

        // Handle WebSocket upgrade requests
        server.on('upgrade', (request, socket, head) => {
            const pathname = url.parse(request.url).pathname;

            if (pathname === '/terminal') {
                wss.handleUpgrade(request, socket, head, (ws) => {
                    wss.emit('connection', ws, request);
                });
            } else {
                socket.destroy();
            }
        });
    } catch (error) {
        console.error("Failed to start server:", error);
        process.exit(1);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Python email-service bridge
// All outbound email is now delegated to the Python microservice on port 5001.
// The legacy sendEmailBrevo / sendEmailResend / sendEmailGmail / sendEmail
// functions are kept below for reference but are no longer called by any route.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Forward an email request to the Python email microservice.
 * @param {string} endpoint  – e.g. '/send-otp-email'
 * @param {object} payload   – JSON body to POST
 */
async function sendEmailViaPython(endpoint, payload) {
    const PYTHON_EMAIL_SERVICE_URL = process.env.PYTHON_EMAIL_SERVICE_URL || 'http://localhost:5001';
    const response = await fetch(`${PYTHON_EMAIL_SERVICE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`Python email service error: ${response.status} ${text}`);
    }
    return response.json();
}

// ── Legacy email helpers (kept for reference, no longer called) ───────────────

async function sendEmailBrevo(to, subject, htmlContent) {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) throw new Error('BREVO_API_KEY is not defined');

    const data = JSON.stringify({
        sender: { name: "Code Editor", email: process.env.EMAIL_USER },
        to: [{ email: to }],
        subject: subject,
        htmlContent: htmlContent
    });

    const options = {
        hostname: 'api.brevo.com',
        port: 443,
        path: '/v3/smtp/email',
        method: 'POST',
        headers: {
            'accept': 'application/json',
            'api-key': apiKey,
            'content-type': 'application/json',
            'content-length': data.length
        }
    };

    return new Promise((resolve, reject) => {
        const req = require('https').request(options, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) resolve(JSON.parse(body));
                else reject(new Error(`Brevo API error: ${res.statusCode} ${body}`));
            });
        });
        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

async function sendEmailResend(to, subject, htmlContent) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error('RESEND_API_KEY is not defined');

    const data = JSON.stringify({
        from: 'CodeStream <onboarding@resend.dev>',
        to: to,
        subject: subject,
        html: htmlContent
    });

    const options = {
        hostname: 'api.resend.com',
        port: 443,
        path: '/emails',
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Content-Length': data.length
        }
    };

    return new Promise((resolve, reject) => {
        const req = require('https').request(options, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    console.log(`[Email] Resend success: ${body}`);
                    resolve(JSON.parse(body));
                } else {
                    reject(new Error(`Resend API error: ${res.statusCode} ${body}`));
                }
            });
        });
        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

async function sendEmailGmail(to, subject, htmlContent) {
    const userEmail = process.env.EMAIL_USER;
    const userPass = process.env.EMAIL_PASS;

    if (!userEmail || !userPass) {
        throw new Error('Gmail credentials (EMAIL_USER or EMAIL_PASS) are missing');
    }

    const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: userEmail,
            pass: userPass
        }
    });

    const mailOptions = {
        from: `"Code Editor" <${userEmail}>`,
        to: to,
        subject: subject,
        html: htmlContent
    };

    try {
        const info = await transporter.sendMail(mailOptions);
        return info;
    } catch (error) {
        throw new Error(`Gmail API error: ${error.message}`);
    }
}

function getEmailTemplate(title, content, buttonText = null, buttonLink = null, isOtp = false) {
    const buttonHtml = buttonText && buttonLink ? `
        <div style="text-align: center; margin: 30px 0;">
            <a href="${buttonLink}" style="background: linear-gradient(45deg, #3498db, #2c3e50); color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                ${buttonText}
            </a>
        </div>` : '';

    return `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 0; background-color: #f4f7f9; color: #333; }
            .wrapper { width: 100%; padding: 20px 0; }
            .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.05); }
            .header { background: #2c3e50; padding: 30px; text-align: center; color: white; }
            .header h1 { margin: 0; font-size: 24px; letter-spacing: 1px; }
            .body { padding: 40px 30px; line-height: 1.6; }
            .body h2 { color: #2c3e50; margin-top: 0; font-size: 20px; }
            .otp-box { background: #f8f9fa; border: 2px dashed #3498db; border-radius: 8px; padding: 20px; text-align: center; margin: 25px 0; }
            .otp-code { font-size: 32px; font-weight: bold; color: #2c3e50; letter-spacing: 5px; margin: 0; }
            .footer { background: #f8f9fa; padding: 20px; text-align: center; color: #888; font-size: 12px; border-top: 1px solid #eee; }
            .footer p { margin: 5px 0; }
            @media only screen and (max-width: 600px) {
                .container { width: 95% !important; }
            }
        </style>
    </head>
    <body>
        <div class="wrapper">
            <div class="container">
                <div class="header">
                    <h1>CodeStream</h1>
                </div>
                <div class="body">
                    <h2>${title}</h2>
                    ${content}
                    ${buttonHtml}
                </div>
                <div class="footer">
                    <p>&copy; 2026 CodeStream IDE. All rights reserved.</p>
                    <p>Building the future of coding, together.</p>
                </div>
            </div>
        </div>
    </body>
    </html>
    `;
}

// Legacy wrapper (kept for reference, no longer called by routes)
async function sendEmail(to, subject, htmlContent) {
    const preferredService = process.env.EMAIL_SERVICE?.toLowerCase() || 'resend';

    // Define the order of services to try
    const services = [preferredService, 'resend', 'gmail', 'brevo'];
    const uniqueServices = [...new Set(services)]; // Remove duplicates

    let lastError;

    for (const service of uniqueServices) {
        try {
            console.log(`[Email] Attempting to send using service: ${service}`);
            if (service === 'gmail') {
                return await sendEmailGmail(to, subject, htmlContent);
            } else if (service === 'brevo') {
                return await sendEmailBrevo(to, subject, htmlContent);
            } else if (service === 'resend') {
                return await sendEmailResend(to, subject, htmlContent);
            }
        } catch (error) {
            console.warn(`[Email] ${service} failed: ${error.message}`);
            lastError = error;
            // Continue to next service
        }
    }

    throw new Error(`All email services failed. Last error: ${lastError.message}`);
}

function generateOTP() {
    return crypto.randomInt(100000, 999999).toString();
}

const otpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 3,
    message: 'Too many OTP requests, please try again later',
    standardHeaders: true,
    legacyHeaders: false
});

// Codes and passwords cannot be tried out one after another
const guessLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    skipSuccessfulRequests: true,
    message: 'Too many attempts. Please wait a few minutes and try again.',
    standardHeaders: true,
    legacyHeaders: false
});

const passwordResetLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 3,
    message: 'Too many password reset requests, please try again later',
    standardHeaders: true,
    legacyHeaders: false
});

const PAGES = ['/', '/editor', '/frontend-editor', '/features', '/login', '/reset-password', '/reset-success', '/profile', '/contact', '/help', '/privacy', '/terms', '/admin'];
app.get(PAGES, (req, res) => sendSite(res));
app.get('/register', (req, res) => res.redirect('/login?mode=register'));

// Google OAuth routes
app.get('/auth/google', (req, res) => {
    const redirectPath = req.query.redirect || '';
    const authUrl = getGoogleAuthURL(redirectPath);
    res.redirect(authUrl);
});

// Google OAuth callback route
app.get('/auth/google/callback', async (req, res) => {
    try {
        const { code } = req.query;

        if (!code) {
            return res.status(400).json({ error: 'Authorization code missing' });
        }

        // Exchange authorization code for access token
        const { tokens } = await oauth2Client.getToken(code);
        oauth2Client.setCredentials(tokens);

        // Get user info
        const oauth2 = google.oauth2({
            auth: oauth2Client,
            version: 'v2'
        });

        const { data } = await oauth2.userinfo.get();

        // Check if user exists in your database
        const db = getDb();
        const users = db.collection('users');

        let user = await users.findOne({ email: data.email });

        if (!user) {
            // Create new user
            const newUser = {
                email: data.email,
                name: data.name,
                googleId: data.id,
                picture: data.picture,
                createdAt: new Date(),
                isGoogleAuth: true
            };

            const result = await users.insertOne(newUser);
            user = { ...newUser, _id: result.insertedId };
        }

        // Generate JWT token
        const token = jwt.sign(
            {
                userId: user._id,
                email: user.email,
                isAdmin: ADMIN_EMAILS.includes(user.email) || user.isAdmin === true,
                isGoogleAuth: true,
                picture: user.picture
            },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        // Redirect to requested path or login (to show editor choice popup), with token in URL (page will set cookie)
        const statePath = req.query.state && decodeURIComponent(String(req.query.state));
        // Only to a page of this site: the state can be written by anyone
        const redirectTo = statePath && /^\/(?![/\\])/.test(statePath) ? statePath : '/login';
        const sep = redirectTo.includes('?') ? '&' : '?';
        res.redirect(`${redirectTo}${sep}token=${encodeURIComponent(token)}`);

    } catch (error) {
        console.error('Google OAuth callback error:', error);
        res.status(500).send('Authentication failed. Please try again.');
    }
});

function authenticateAdmin(req, res, next) {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) return res.status(401).json({ error: 'No token provided' });

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Explicit admin check
        const isUserAdmin = decoded.isAdmin || ADMIN_EMAILS.includes(decoded.email);

        if (!isUserAdmin) {
            return res.status(403).json({
                error: 'Admin access required'
            });
        }

        req.user = decoded;
        next();
    } catch (err) {
        res.status(403).json({
            error: 'Invalid token',
            details: process.env.NODE_ENV === 'development' ? err.message : null
        });
    }
}

app.get('/api/verify-admin-token', authenticateAdmin, (req, res) => {
    res.json({
        valid: true,
        user: req.user
    });
});

app.post('/api/contact', async (req, res) => {
    try {
        const { name, email, subject, message } = req.body;

        // Validate input
        if (!name || !email || !subject || !message) {
            return res.status(400).json({
                success: false,
                message: 'All fields are required'
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid email format'
            });
        }

        // Create ticket
        const ticket = {
            name,
            email,
            subject,
            message,
            status: 'open',
            createdAt: new Date(),
            ticketId: `TKT-${Date.now().toString(36).toUpperCase()}`
        };

        // Save to database
        await contactSubmissions.insertOne(ticket);

        // Send confirmation email via Python microservice
        try {
            await sendEmailViaPython('/send-contact-email', {
                to: email,
                name,
                subject,
                message,
                ticketId: ticket.ticketId
            });
            console.log(`[API] Contact ticket confirmation email sent to ${email}`);
        } catch (emailError) {
            console.error(`[API] Contact ticket confirmation email failed: ${emailError.message}`);
        }

        res.json({
            success: true,
            message: 'Message received successfully',
            ticketId: ticket.ticketId
        });

    } catch (error) {
        console.error('Contact submission error:', error);
        res.status(500).json({
            success: false,
            message: 'Database error. Please try again later.'
        });
    }
});

app.get('/api/admin/tickets', authenticateAdmin, async (req, res) => {
    try {
        const tickets = await contactSubmissions.find().sort({ createdAt: -1 }).toArray();
        res.json(tickets);
    } catch (error) {
        console.error('Error fetching tickets:', error);
        res.status(500).json({ error: 'Failed to fetch tickets' });
    }
});

app.put('/api/admin/tickets/:id', authenticateAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { status, resolutionNotes } = req.body;

        if (!['open', 'in-progress', 'resolved'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }

        const ticket = await contactSubmissions.findOne({ _id: new ObjectId(id) });
        if (!ticket) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        const result = await contactSubmissions.updateOne(
            { _id: new ObjectId(id) },
            { $set: { status, updatedAt: new Date(), ...(typeof resolutionNotes === 'string' ? { resolutionNotes: resolutionNotes.slice(0, 2000) } : {}) } }
        );

        if (result.modifiedCount > 0) {
            // Send notification for noteworthy status changes
            if (status === 'in-progress' || status === 'resolved') {
                sendTicketUpdateEmail({ ...ticket, ...(typeof resolutionNotes === 'string' ? { resolutionNotes } : {}) }, status);
            }
        }

        res.json({ success: true, message: 'Ticket updated' });
    } catch (error) {
        console.error('Error updating ticket:', error);
        res.status(500).json({ error: 'Failed to update ticket' });
    }
});

async function sendTicketUpdateEmail(ticket, status) {
    try {
        // Delegate to Python microservice
        await sendEmailViaPython('/send-ticket-update-email', {
            to: ticket.email,
            name: ticket.name,
            ticketId: ticket.ticketId,
            subject: ticket.subject,
            status,
            resolutionNotes: ticket.resolutionNotes || null
        });
        console.log(`[API] Ticket status update email sent to ${ticket.email} (${status})`);
    } catch (error) {
        console.error('Error sending ticket update email:', error);
    }
}

app.post('/send-otp', otpLimiter, async (req, res) => {
    try {
        const { email } = req.body;
        console.log(`[API] Received OTP request for: ${email}`);
        const db = getDb();
        const users = db.collection('users');
        const otps = db.collection('otps');

        if (!email) {
            return res.status(400).json({ error: 'Email is required' });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ error: 'Invalid email format' });
        }

        const existingUser = await users.findOne({ email });
        if (existingUser) {
            console.log(`[API] OTP Request Failed: Email ${email} already registered`);
            return res.status(400).json({ error: 'Email already registered' });
        }

        const otp = generateOTP();
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

        await otps.updateOne(
            { email },
            { $set: { otp, expiresAt } },
            { upsert: true }
        );

        console.log('Attempting to send OTP email to:', email);

        try {
            await sendEmailViaPython('/send-otp-email', { to: email, otp });
            console.log('Email sent successfully to:', email);
            res.json({ message: 'OTP sent successfully' });
        } catch (emailError) {
            console.warn(`[API] Email send failed: ${emailError.message}`);
            console.log('\n==================================================');
            console.log(`[SANDBOX OTP FALLBACK]`);
            console.log(`To: ${email}`);
            console.log(`OTP Code: ${otp}`);
            console.log('==================================================\n');
            res.json({
                message: 'OTP generated successfully. (Check server logs if using unverified Resend sandbox email!)',
                simulated: true
            });
        }
    } catch (error) {
        console.error('Email sending error details:', {
            message: error.message,
            stack: error.stack,
            code: error.code,
            command: error.command
        });
        res.status(500).json({
            error: 'Failed to send OTP',
            details: error.message
        });
    }
});

app.post('/verify-otp', guessLimiter, async (req, res) => {
    try {
        const { email, otp, loginPassword } = req.body;
        if (typeof email !== 'string' || typeof otp !== 'string' || typeof loginPassword !== 'string') {
            return res.status(400).json({ error: 'Email, code and password are required' });
        }
        const db = getDb();
        const users = db.collection('users');
        const otps = db.collection('otps');

        const otpRecord = await otps.findOne({ email });
        if (!otpRecord || otpRecord.otp !== otp) {
            return res.status(400).json({ error: 'Invalid OTP' });
        }

        if (loginPassword.length < 8) {
            return res.status(400).json({ error: 'Login password must be at least 8 characters' });
        }

        if (new Date() > otpRecord.expiresAt) {
            return res.status(400).json({ error: 'OTP expired' });
        }

        const hashedLoginPassword = await bcrypt.hash(loginPassword, 10);

        await users.insertOne({
            email,
            loginPassword: hashedLoginPassword,
            createdAt: new Date()
        });

        await otps.deleteOne({ email });
        res.json({ message: 'Registration successful' });
    } catch (error) {
        console.error('Error verifying OTP:', error);
        res.status(500).json({ error: 'Registration failed' });
    }
});

function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid or expired token' });
        }
        req.user = user;
        next();
    });
}

app.get('/verify-token', authenticateToken, (req, res) => {
    res.json({
        valid: true,
        user: {
            ...req.user,
            isAdmin: ADMIN_EMAILS.includes(req.user.email) || req.user.isAdmin === true,
            isGoogleAuth: req.user.isGoogleAuth || false,
            picture: req.user.picture || null
        }
    });
});

// Get user statistics for profile dashboard
app.get('/api/user-stats', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.userId;
        const codeCount = (await store.codes.ofUser(userId)).length;
        const projectCount = (await store.projects.ofUser(userId)).length;

        // Get user creation date if available from DB
        const db = getDb();
        const users = db.collection('users');
        const user = await users.findOne({ _id: new ObjectId(userId) });
        const memberSince = user ? user.createdAt : new Date();

        res.json({
            success: true,
            stats: {
                codeCount,
                projectCount,
                totalItems: codeCount + projectCount,
                memberSince: memberSince
            }
        });
    } catch (error) {
        console.error('Error fetching user stats:', error);
        res.status(500).json({ error: 'Failed to fetch user statistics' });
    }
});

app.post('/login', guessLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;
        const db = getDb();
        const users = db.collection('users');

        if (typeof email !== 'string' || typeof password !== 'string') {
            return res.status(400).json({ error: 'Email and password are required' });
        }
        const user = await users.findOne({ email });
        if (user && !user.loginPassword) {
            return res.status(401).json({ error: 'This account was made with Google. Please use the Google button.' });
        }
        if (!user) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const isMatch = await bcrypt.compare(password, user.loginPassword);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const token = jwt.sign(
            {
                userId: user._id,
                email: user.email,
                isAdmin: ADMIN_EMAILS.includes(user.email) || user.isAdmin === true,
                isGoogleAuth: false
            },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            message: 'Login successful',
            token,
            user: {
                email: user.email,
                userId: user._id
            },
            redirect: '/editor'
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Could not sign you in. Please try again.' });
    }
});

// Delete user account and all associated data
app.delete('/api/delete-account', authenticateToken, async (req, res) => {
    try {
        const { password } = req.body;
        const userId = req.user.userId;
        const db = getDb();
        const users = db.collection('users');
        const codes = db.collection('codes');
        const sharedCodes = db.collection('sharedCodes');

        console.log(`[Account Deletion] Attempting to delete user: ${userId}`);

        // Get user to verify password
        const user = await users.findOne({ _id: new ObjectId(userId) });
        if (!user) {
            console.log(`[Account Deletion] User not found: ${userId}`);
            return res.status(404).json({ error: 'User not found' });
        }

        // Verify password (skip for Google OAuth users)
        // A user is a Google user if they have googleId and no hashed loginPassword
        const isGoogleUser = user.googleId && !user.loginPassword;

        if (!isGoogleUser) {
            console.log(`[Account Deletion] Standard user verification for: ${user.email}`);
            if (!password) {
                return res.status(400).json({ error: 'Password required for account deletion' });
            }
            const isMatch = await bcrypt.compare(password, user.loginPassword);
            if (!isMatch) {
                console.log(`[Account Deletion] Incorrect password for: ${user.email}`);
                return res.status(401).json({ error: 'Incorrect password' });
            }
        } else {
            console.log(`[Account Deletion] Google OAuth user verification (password skip) for: ${user.email}`);
        }

        // Delete all user data
        console.log(`[Account Deletion] Deleting data for user: ${userId}`);

        for (const kind of ['codes', 'shares', 'projects', 'assets']) await store[kind].removeOfUser(userId);
        await codes.deleteMany({ userId: userId.toString() });
        await sharedCodes.deleteMany({ userId: userId.toString() });

        // Then the account itself
        const deleteResult = await users.deleteOne({ _id: new ObjectId(userId) });
        console.log(`[Account Deletion] User record deleted: ${deleteResult.deletedCount}`);

        res.json({
            message: 'Account and all associated data deleted successfully',
            success: true
        });
    } catch (error) {
        console.error('[Account Deletion] ERROR:', error);
        res.status(500).json({ error: 'Failed to delete account' });
    }
});


app.post('/forgot-password', passwordResetLimiter, async (req, res) => {
    try {
        const email = String(req.body.email || '');
        const db = getDb();
        const users = db.collection('users');
        const passwordResets = db.collection('passwordResets');

        if (!email) {
            return res.status(400).json({ error: 'Email is required' });
        }

        const user = await users.findOne({ email });
        if (!user) {
            return res.status(404).json({ error: 'Email not found' });
        }

        const token = jwt.sign(
            { userId: user._id, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: '1h' }
        );

        await passwordResets.updateOne(
            { email },
            { $set: { token, expiresAt: new Date(Date.now() + 3600000) } },
            { upsert: true }
        );

        const protocol = req.headers['x-forwarded-proto'] || req.protocol;
        const host = req.headers.host;
        const resetLink = `${protocol}://${host}/reset-password?token=${token}`;

        try {
            await sendEmailViaPython('/send-reset-email', { to: email, resetLink });
            res.json({
                message: 'Password reset email sent'
            });
        } catch (emailError) {
            console.warn(`[API] Password reset email send failed: ${emailError.message}`);
            console.log('\n==================================================');
            console.log(`[SANDBOX PASSWORD RESET FALLBACK]`);
            console.log(`To: ${email}`);
            console.log(`Reset Link: ${resetLink}`);
            console.log('==================================================\n');
            res.json({
                message: 'Password reset link generated (Check server logs if using unverified Resend sandbox email!)',
                simulated: true
            });
        }
    } catch (error) {
        console.error('Forgot Password Error:', error);
        res.status(500).json({ error: 'Failed to process password reset' });
    }
});

app.post('/reset-password', async (req, res) => {
    try {
        const { email, token, newPassword } = req.body;
        const db = getDb();
        const users = db.collection('users');
        const passwordResets = db.collection('passwordResets');

        if (typeof email !== 'string' || typeof token !== 'string' || typeof newPassword !== 'string') {
            return res.status(400).json({ error: 'All fields are required' });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters' });
        }

        const resetRecord = await passwordResets.findOne({ email, token });
        if (!resetRecord) {
            return res.status(400).json({ error: 'Invalid or expired token' });
        }

        try {
            jwt.verify(token, process.env.JWT_SECRET);
        } catch (err) {
            await passwordResets.deleteOne({ email });
            return res.status(400).json({ error: 'Invalid or expired token' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await users.updateOne(
            { email },
            { $set: { loginPassword: hashedPassword } }
        );

        await passwordResets.deleteOne({ email });

        res.json({ message: 'Password updated successfully' });
    } catch (error) {
        console.error('Reset Password Error:', error);
        res.status(500).json({ error: 'Failed to reset password' });
    }
});

app.post('/logout', authenticateToken, (req, res) => {
    res.json({
        success: true,
        message: 'Logout successful'
    });
});

function autoInjectFlush(code, lang) {
    console.log('🔄 [DEBUG] Processing code for language:', lang);

    if (lang === 'C' || lang === 'Cpp') {
        let processedCode = code;

        // 1. Check if stdio.h is included
        if (!processedCode.includes('#include <stdio.h>') && !processedCode.includes('#include<stdio.h>')) {
            console.log('📝 [DEBUG] Adding stdio.h include');
            processedCode = '#include <stdio.h>\n' + processedCode;
        }

        // 2. Add fflush after printf statements
        processedCode = processedCode.replace(
            /printf\s*\([^;]*\)\s*;(?!\s*fflush)/g,
            (match) => {
                if (match.includes('\\n")')) {
                    return match;
                }
                return match + '\nfflush(stdout);';
            }
        );

        // 3. Check for scanf/gets/getchar without preceding printf
        const hasScanf = /scanf\s*\(/.test(processedCode);
        const hasGets = /gets\s*\(/.test(processedCode);
        const hasGetChar = /getchar\s*\(/.test(processedCode);

        if ((hasScanf || hasGets || hasGetChar)) {
            console.log('🔍 [DEBUG] Found input functions');

            // Check if there's any printf before the first input
            const firstInputIndex = Math.min(
                processedCode.indexOf('scanf'),
                processedCode.indexOf('gets'),
                processedCode.indexOf('getchar')
            ).filter(i => i !== -1);

            if (firstInputIndex !== -1) {
                const codeBeforeInput = processedCode.substring(0, firstInputIndex);
                const hasPrintBeforeInput = /printf|puts|putchar/.test(codeBeforeInput);

                if (!hasPrintBeforeInput) {
                    console.log('⚠️ [DEBUG] No print before input - adding prompt');

                    // Add a simple prompt before the first input
                    if (hasScanf) {
                        processedCode = processedCode.replace(
                            /(scanf\s*\([^;]*\);)/,
                            'printf("Enter input: ");\nfflush(stdout);\n$1'
                        );
                    } else if (hasGets) {
                        processedCode = processedCode.replace(
                            /(gets\s*\([^;]*\);)/,
                            'printf("Enter input: ");\nfflush(stdout);\n$1'
                        );
                    }
                }
            }
        }

        return processedCode;
    }

    if (lang === 'Python') {
        // For Python, add prompt before input() if no print statement
        const hasInput = /input\s*\(/.test(code);

        if (hasInput) {
            console.log('🐍 [DEBUG] Found Python input()');

            // Check if there's print before input in the same scope
            const lines = code.split('\n');
            let modifiedCode = code;

            for (let i = 0; i < lines.length; i++) {
                if (lines[i].includes('input(')) {
                    // Check previous non-empty line for print
                    let hasPrintBefore = false;
                    for (let j = i - 1; j >= 0; j--) {
                        if (lines[j].trim() !== '') {
                            if (lines[j].includes('print(')) {
                                hasPrintBefore = true;
                                break;
                            }
                            break;
                        }
                    }

                    if (!hasPrintBefore) {
                        console.log('⚠️ [DEBUG] No print before Python input - adding prompt');
                        lines[i] = 'print("Enter input: ", end="")' + '\n' + lines[i];
                    }
                }
            }

            modifiedCode = lines.join('\n');
            return modifiedCode;
        }
    }

    if (lang === 'Java') {
        // For Java, add prompt before Scanner/System.in.read
        const hasScanner = /Scanner\s*\(/.test(code);
        const hasSystemInRead = /System\.in\.read/.test(code);

        if (hasScanner || hasSystemInRead) {
            console.log('☕ [DEBUG] Found Java input');

            // Check if there's System.out.print before input
            const hasPrintBefore = /System\.out\.(print|println)/.test(code);

            if (!hasPrintBefore) {
                console.log('⚠️ [DEBUG] No print before Java input - adding prompt');

                if (hasScanner) {
                    code = code.replace(
                        /(Scanner\s+\w+\s*=\s*new\s*Scanner\s*\(System\.in\))/,
                        'System.out.print("Enter input: ");\n$1'
                    );
                }
            }
        }
    }

    return code;
}

app.post("/run-interactive", (req, res) => {
    let { code, input, lang } = req.body;
    if (!code || !lang) {
        return res.status(400).json({ error: "Code and language are required!" });
    }

    input = input ?? "";

    let envData = { OS: "windows", cmd: "g++", options: { timeout: 5000 } };

    function handleResponse(res, data) {
        if (data.error) {
            return res.json({ output: `Error: ${data.error}` });
        }
        res.json({ output: data.output });
    }

    try {
        if (lang === "C" || lang === "Cpp") {
            if (input.trim().length === 0) {
                compiler.compileCPP(envData, code, (data) => handleResponse(res, data));
            } else {
                compiler.compileCPPWithInput(envData, code, input, (data) => handleResponse(res, data));
            }
        } else if (lang === "Python") {
            compiler.compilePythonWithInput(envData, code, input, (data) => handleResponse(res, data));
        } else if (lang === "Java") {
            compiler.compileJavaWithInput(envData, code, input, (data) => handleResponse(res, data));
        } else {
            return res.status(400).json({ error: "Unsupported language!" });
        }
    } catch (error) {
        console.error("Compilation Error:", error);
        return res.status(500).json({ error: "Server error!" });
    }
});

app.post("/lint", async (req, res) => {
    const { code, lang } = req.body;
    if (!code || !lang) {
        return res.status(400).json({ error: "Code and language are required!" });
    }

    const id = uuidv4();
    let tempFile;
    let command;

    if (lang === "Python") {
        tempFile = path.join(tempDir, `${id}.py`);
        fs.writeFileSync(tempFile, code);
        command = `python -m py_compile "${tempFile}"`;
    } else if (lang === "Cpp" || lang === "C") {
        tempFile = path.join(tempDir, `${id}.cpp`);
        fs.writeFileSync(tempFile, code);
        command = `g++ -fsyntax-only "${tempFile}"`;
    } else if (lang === "Java") {
        const classMatch = code.match(/public\s+class\s+([a-zA-Z0-9_$]+)/);
        const className = classMatch ? classMatch[1] : "TempClass";
        tempFile = path.join(tempDir, `${className}.java`);
        fs.writeFileSync(tempFile, code);
        command = `javac -Xlint "${tempFile}"`;
    } else {
        return res.status(400).json({ error: "Unsupported language for linting!" });
    }

    const { exec } = require("child_process");
    exec(command, (error, stdout, stderr) => {
        // Clean up temp file
        try {
            if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
            if (lang === "Java") {
                const classFile = tempFile.replace(".java", ".class");
                if (fs.existsSync(classFile)) fs.unlinkSync(classFile);
            }
        } catch (e) {
            console.error("Error cleaning up lint temp file:", e);
        }

        if (!error && !stderr) {
            return res.json({ errors: [] });
        }

        const output = stderr || stdout;
        const errors = parseCompilerErrors(output, lang, tempFile);
        res.json({ errors });
    });
});

function parseCompilerErrors(output, lang, fileName) {
    const errors = [];
    const lines = output.split("\n");

    if (lang === "Python") {
        let currentError = null;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const lineMatch = line.match(/File ".*", line (\d+)/);
            if (lineMatch) {
                currentError = {
                    line: parseInt(lineMatch[1]) - 1,
                    column: 0,
                    message: ""
                };
            } else if (currentError && line.includes("SyntaxError:")) {
                currentError.message = line.trim();
                errors.push(currentError);
                currentError = null;
            }
        }
    } else if (lang === "Cpp" || lang === "C" || lang === "Java") {
        lines.forEach(line => {
            const match = line.match(/([^:]+):(\d+):(?:(\d+):)?\s+(error|warning|info):\s+(.*)/);
            if (match) {
                errors.push({
                    line: parseInt(match[2]) - 1,
                    column: match[3] ? parseInt(match[3]) - 1 : 0,
                    severity: match[4] === "error" ? "error" : "warning",
                    message: match[5]
                });
            }
        });
    }

    return errors;
}

// Answers with a readable message when the database cannot be reached
const guarded = (work, message) => async (req, res) => {
    try {
        await work(req, res);
    } catch (error) {
        console.error(message, error);
        if (!res.headersSent) res.status(500).json({ error: message });
    }
};
const cleanName = (name) => String(name || '').trim().slice(0, 80);

/** The record if it belongs to the person asking; otherwise the refusal has been sent */
async function ownRecord(kind, req, res, what) {
    const record = await store[kind].get(req.params.id);
    if (!record) {
        res.status(404).json({ error: `${what} not found` });
        return null;
    }
    if (record.userId !== req.user.userId) {
        res.status(403).json({ error: `This ${what.toLowerCase()} belongs to someone else` });
        return null;
    }
    return record;
}

app.post("/save-code", authenticateToken, guarded(async (req, res) => {
    const { code, lang, id } = req.body;
    const name = cleanName(req.body.name);
    if (!code || !lang || !name) {
        return res.status(400).json({ error: "Code, language, and name are required!" });
    }
    // Saving again under the same name replaces the earlier version
    const before = id ? await store.codes.get(id) : null;
    const mine = before && before.userId === req.user.userId ? before : null;
    const record = await store.codes.put({
        id: mine ? mine.id : uuidv4(),
        name,
        code,
        lang,
        userId: req.user.userId,
        userEmail: req.user.email,
        createdAt: mine ? mine.createdAt : new Date(),
        updatedAt: new Date()
    });
    res.json({ id: record.id, name, lang });
}, "Failed to save the code"));

app.get("/saved-codes", authenticateToken, guarded(async (req, res) => {
    const codes = await store.codes.ofUser(req.user.userId);
    res.json(codes.map(({ id, name, lang, createdAt, updatedAt }) => ({ id, name, lang, createdAt, updatedAt })));
}, "Failed to retrieve saved codes"));

app.get("/get-code/:id", authenticateToken, guarded(async (req, res) => {
    const record = await ownRecord('codes', req, res, 'Code');
    if (record) res.json(record);
}, "Failed to load code"));

app.delete('/delete-code/:id', authenticateToken, guarded(async (req, res) => {
    const record = await ownRecord('codes', req, res, 'Code');
    if (!record) return;
    await store.codes.remove(record.id);
    res.json({ success: true, message: "Code deleted successfully" });
}, "Failed to delete code"));

app.put('/rename-code/:id', authenticateToken, guarded(async (req, res) => {
    const name = cleanName(req.body.name);
    if (!name) return res.status(400).json({ error: "Name is required" });
    const record = await ownRecord('codes', req, res, 'Code');
    if (!record) return;
    await store.codes.put({ ...record, name, updatedAt: new Date() });
    res.json({ success: true, message: "Code renamed successfully", name });
}, "Failed to rename code"));

const originOf = (req) => `${req.protocol}://${req.headers.host}`;

app.post('/api/frontend/save', authenticateToken, guarded(async (req, res) => {
    const { files, assets, structure, id } = req.body;
    const name = cleanName(req.body.name) || 'Untitled Project';
    const before = id ? await store.projects.get(id) : null;
    const mine = before && before.userId === req.user.userId ? before : null;
    const project = await store.projects.put({
        id: mine ? mine.id : uuidv4(),
        name,
        files: files || {},
        assets: assets || [],
        structure: structure || {},
        userId: req.user.userId,
        userEmail: req.user.email,
        createdAt: mine ? mine.createdAt : new Date(),
        updatedAt: new Date()
    });
    res.json({
        success: true,
        projectId: project.id,
        // The slash at the end keeps relative links inside this project
        shareUrl: `${originOf(req)}/frontend/${project.id}/`,
        message: 'Project saved successfully'
    });
}, 'Failed to save project'));

// Anyone with the link may read a project, but not who made it
app.get('/api/frontend/project/:id', guarded(async (req, res) => {
    const project = await store.projects.get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const { userEmail, userId, deploymentHTML, ...open } = project;
    res.json(open);
}, 'Failed to load project'));

app.put('/api/frontend/rename/:id', authenticateToken, guarded(async (req, res) => {
    const name = cleanName(req.body.name);
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const project = await ownRecord('projects', req, res, 'Project');
    if (!project) return;
    await store.projects.put({ ...project, name, updatedAt: new Date() });
    res.json({ success: true, message: 'Project renamed successfully', name });
}, 'Failed to rename project'));

// The same builder as the playground's live preview
const pageBuilder = import('./shared/build-page.mjs');

// Asset upload endpoint - using busboy for multipart/form-data parsing
app.post('/api/frontend/upload-assets', authenticateToken, (req, res) => {
    try {
        let busboy;
        try {
            busboy = require('busboy');
        } catch (e) {
            return res.status(500).json({
                error: 'busboy package required. Install with: npm install busboy'
            });
        }

        const refused = [];
        const bb = busboy({ headers: req.headers, limits: { fileSize: 10 * 1024 * 1024 } });
        let fileCount = 0;
        const maxFiles = 10;

        const saving = [];
        bb.on('file', (field, file, info) => {
            const { filename, mimeType } = info;
            // Pictures and fonts only: anything else could be a page that runs on this address
            const type = store.assets.typeOf(filename || '');
            if (fileCount >= maxFiles || !type) {
                refused.push(filename);
                file.resume();
                return;
            }
            fileCount++;
            const parts = [];
            file.on('data', (data) => parts.push(data));
            file.on('end', () => {
                if (file.truncated) return refused.push(filename);
                const data = Buffer.concat(parts);
                const id = uuidv4();
                saving.push(store.assets.put(id, { type, userId: String(req.user.userId), name: filename, data }).then(() => ({
                    id, filename, size: data.length, mimetype: mimeType, url: `/api/frontend/asset/${id}`, uploadedAt: new Date()
                })));
            });
        });

        bb.on('close', async () => {
            try {
                const saved = await Promise.all(saving);
                if (res.headersSent) return;
                if (!saved.length) return res.status(400).json({ error: 'Nothing was uploaded. Use images or fonts of up to 10 MB each.' });
                res.json({ success: true, assets: saved, refused });
            } catch (error) {
                console.error('Asset upload error:', error);
                if (!res.headersSent) res.status(500).json({ error: 'Failed to store the files' });
            }
        });

        bb.on('error', (err) => {
            console.error('Busboy error:', err);
            if (!res.headersSent) {
                res.status(500).json({ error: 'Error processing upload: ' + err.message });
            }
        });

        req.pipe(bb);
    } catch (error) {
        console.error('Error uploading assets:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to upload assets: ' + error.message });
        }
    }
});

const sendAsset = (res, asset) => {
    res.setHeader('Content-Type', asset.type);
    // An SVG opened by itself must not run scripts here
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(asset.data);
};
const sendProblem = (res, status, text) => res.status(status).type('text').send(text);

app.get('/api/frontend/asset/:assetId', async (req, res) => {
    try {
        const asset = await store.assets.get(req.params.assetId);
        return asset ? sendAsset(res, asset) : sendProblem(res, 404, 'Asset not found');
    } catch (error) {
        console.error('Error serving asset:', error);
        return sendProblem(res, 500, 'Error loading asset');
    }
});

app.delete('/api/frontend/asset/:assetId', authenticateToken, guarded(async (req, res) => {
    const asset = await store.assets.get(req.params.assetId);
    if (!asset) return res.status(404).json({ error: 'Asset not found' });
    if (asset.userId !== String(req.user.userId)) return res.status(403).json({ error: 'This file belongs to someone else' });
    await store.assets.remove(req.params.assetId);
    res.json({ success: true, message: 'Asset deleted' });
}, 'Failed to delete asset'));

// A saved web project, page by page, with its styles, scripts, pictures and fonts
app.get('/frontend/:id/:fileName(*)?', async (req, res) => {
    try {
        const project = await store.projects.get(req.params.id);
        if (!project) return sendProblem(res, 404, 'Project not found');
        const { buildPage, findPage } = await pageBuilder;
        const wanted = req.params.fileName || '';
        const kind = wanted.endsWith('.js') ? 'js' : wanted.endsWith('.css') ? 'css' : 'html';
        const file = wanted ? project.files?.[kind]?.[wanted] : undefined;
        const page = findPage(project.files, wanted);

        if (kind !== 'html' && file !== undefined) return res.type(kind).send(file);
        if (!page) {
            const asset = (project.assets || []).find((a) => a.filename === wanted);
            const found = asset && await store.assets.get(asset.id);
            return found ? sendAsset(res, found) : sendProblem(res, 404, 'File not found in project');
        }
        // People's own pages run apart from CodeStream, so none of them can read a visitor's login
        res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads");
        return res.type('html').send(buildPage(project, page, { origin: originOf(req) }));
    } catch (error) {
        console.error('Error serving project:', error);
        return sendProblem(res, 500, 'Error loading project');
    }
});

// Simple health check for Railway
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        service: 'code-editor',
        version: '1.0.0'
    });
});

app.get('/api/frontend/projects', authenticateToken, guarded(async (req, res) => {
    const projects = await store.projects.ofUser(req.user.userId);
    res.json(projects.map((p) => ({
        id: p.id,
        name: p.name,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        shareUrl: `${originOf(req)}/frontend/${p.id}/`,
        fileCount: Object.values(p.files || {}).reduce((n, group) => n + Object.keys(group || {}).length, 0),
        assetCount: (p.assets || []).length
    })));
}, 'Failed to load projects'));

app.delete('/api/frontend/project/:id', authenticateToken, guarded(async (req, res) => {
    const project = await ownRecord('projects', req, res, 'Project');
    if (!project) return;
    await store.projects.remove(project.id);
    res.json({ success: true, message: 'Project deleted successfully' });
}, 'Failed to delete project'));

app.post('/share-code/:id', authenticateToken, guarded(async (req, res) => {
    const record = await ownRecord('codes', req, res, 'Code');
    if (!record) return;
    const shareId = uuidv4();
    const created = new Date().toISOString();
    await store.shares.put({ id: shareId, code: record.code, lang: record.lang, name: record.name, userId: record.userId, created });
    res.json({ shareId, created });
}, 'Failed to share code'));

app.get('/shared/:shareId', async (req, res) => {
    const share = await store.shares.get(req.params.shareId).catch(() => null);
    sendSite(res, share ? 200 : 404);
});

app.get('/shared-data/:shareId', guarded(async (req, res) => {
    const share = await store.shares.get(req.params.shareId);
    if (!share) return res.status(404).json({ error: 'Shared code not found' });
    res.json({ code: share.code, lang: share.lang, name: share.name || 'Untitled', created: share.created, shareId: share.id });
}, 'Error loading shared code'));

app.post('/admin-login', guessLimiter, async (req, res) => {
    const { username, password } = req.body;

    if (username === process.env.ADMIN_USERNAME &&
        password === process.env.ADMIN_PASSWORD) {

        // This is where you add the payload structure
        const tokenPayload = {
            username: "codeEditor",
            isAdmin: true,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + (8 * 60 * 60)
        };

        const token = jwt.sign(
            tokenPayload,
            process.env.JWT_SECRET,
            { algorithm: 'HS256' }
        );

        return res.json({ token });
    }
    res.status(401).json({ error: 'Invalid credentials' });
});

app.delete('/api/admin/tickets/:id', authenticateAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const db = getDb();
        const contactSubmissions = db.collection('contactSubmissions');

        // Get the ticket first (for sending deletion email if needed)
        const ticket = await contactSubmissions.findOne({ _id: new ObjectId(id) });
        if (!ticket) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        // Delete the ticket
        const result = await contactSubmissions.deleteOne({ _id: new ObjectId(id) });

        if (result.deletedCount === 0) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        // Send deletion notification email via Python microservice
        await sendDeletionEmail(ticket);

        res.json({ success: true, message: 'Ticket deleted successfully' });
    } catch (error) {
        console.error('Error deleting ticket:', error);
        res.status(500).json({ error: 'Failed to delete ticket' });
    }
});

async function sendDeletionEmail(ticket) {
    try {
        await sendEmailViaPython('/send-deletion-email', {
            to: ticket.email,
            name: ticket.name,
            ticketId: ticket.ticketId,
            subject: ticket.subject,
            createdAt: ticket.createdAt
        });
        console.log(`Deletion email sent to ${ticket.email}`);
    } catch (error) {
        console.error('Error sending deletion email:', error);
    }
}

// WebSocket connection handling
wss.on('connection', (ws) => {
    console.log('🔵 [DEBUG] New terminal WebSocket connection established');

    let process = null;
    let tempFiles = [];
    let currentJavaClassName = 'Main';

    ws.on('message', (data) => {
        try {
            const message = JSON.parse(data);
            console.log('📨 [DEBUG] WebSocket message received:', {
                type: message.type,
                lang: message.lang,
                codeLength: message.code ? message.code.length : 0
            });

            switch (message.type) {
                case 'execute':
                    console.log('🚀 [DEBUG] Execute command received for language:', message.lang);
                    if (process) {
                        console.log('⚠️ [DEBUG] Killing previous process');
                        process.kill('SIGTERM');
                        setTimeout(() => cleanupTempFiles(), 1000);
                    }
                    executeCode(ws, message.code, message.lang);
                    break;

                case 'input':
                    console.log('⌨️ [DEBUG] Input received:', JSON.stringify(message.data));
                    console.log('🔍 [DEBUG] Process state:', {
                        exists: !!process,
                        hasStdin: !!(process && process.stdin),
                        stdinDestroyed: process ? process.stdin.destroyed : 'N/A',
                        pid: process ? process.pid : 'N/A'
                    });
                    if (process && process.stdin && !process.stdin.destroyed) {
                        let inputData = message.data;
                        if (!inputData.endsWith('\n')) {
                            inputData += '\n';
                        }
                        try {
                            const written = process.stdin.write(inputData);
                            console.log('✅ [DEBUG] Input sent to process, written:', written);
                        } catch (err) {
                            console.error('💥 [DEBUG] Error writing to stdin:', err);
                        }
                    } else {
                        console.log('❌ [DEBUG] Process stdin not available or destroyed');
                        ws.send(JSON.stringify({
                            type: 'output',
                            data: '\x1b[33m⚠ Warning: Input not sent - process may have ended\x1b[0m\r\n'
                        }));
                    }
                    break;

                default:
                    console.log('❓ [DEBUG] Unknown message type:', message.type);
            }
        } catch (error) {
            console.error('💥 [DEBUG] Error processing WebSocket message:', error);
        }
    });

    ws.on('close', () => {
        console.log('Terminal connection closed');
        if (process) {
            process.kill('SIGTERM');
        }
        setTimeout(() => cleanupTempFiles(), 2000);
    });

    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        if (process) {
            process.kill('SIGTERM');
        }
    });

    function wsAutoInjectFlush(code, lang) {
        if (lang === 'C' || lang === 'Cpp') {
            let processedCode = code;

            // Add stdio.h if not already included
            if (!processedCode.includes('#include <stdio.h>') && !processedCode.includes('#include<stdio.h>')) {
                processedCode = '#include <stdio.h>\n' + processedCode;
            }

            // Add fflush after printf statements that might need immediate display
            processedCode = processedCode.replace(
                /(printf\s*\([^;]*\)\s*;)(?!\s*fflush)/g,
                '$1\nfflush(stdout);'
            );

            return processedCode;
        }
        return code;
    }

    function analyzeJavaCode(code) {
        console.log('🔍 [DEBUG] Analyzing Java code structure');

        // Check for multiple classes
        const classMatches = code.match(/class\s+(\w+)/g);
        if (classMatches && classMatches.length > 1) {
            console.log('⚠️ [DEBUG] Multiple classes found:', classMatches);
            return { hasMultipleClasses: true, classes: classMatches };
        }

        // Check for main method
        const hasMainMethod = /public\s+static\s+void\s+main\s*\(/.test(code);

        // Check for other methods
        const methodMatches = code.match(/(public|private|protected|static|\s) +[\w\<\>\[\]]+\s+(\w+)\s*\([^\)]*\)\s*\{/g);

        return {
            hasClass: !!code.match(/class\s+\w+/),
            className: code.match(/class\s+(\w+)/)?.[1] || 'Main',
            hasMainMethod: hasMainMethod,
            methods: methodMatches || [],
            isSimpleCode: !code.match(/class\s+\w+/) && !hasMainMethod
        };
    }

    function fixJavaCode(code) {
        const analysis = analyzeJavaCode(code);
        console.log('📊 [DEBUG] Java code analysis:', analysis);

        // If code already has a proper structure, leave it alone
        if (analysis.hasClass && analysis.hasMainMethod) {
            console.log('✅ [DEBUG] Code already has class with main method');

            // Ensure class is public
            if (!code.includes('public class')) {
                code = code.replace(/class\s+(\w+)/, 'public class $1');
            }
            return code;
        }

        // If code has class but no main method
        if (analysis.hasClass && !analysis.hasMainMethod) {
            console.log('⚠️ [DEBUG] Class found but no main method');

            // Check if user wrote functions that can be called
            if (analysis.methods.length > 0) {
                console.log('🔄 [DEBUG] Adding main method to call user methods');

                // Extract class name
                const className = analysis.className;

                // Create main method that calls user methods
                const mainMethod = `
    public static void main(String[] args) {
        ${className} obj = new ${className}();
        System.out.println("Program starting...");
        
        // Try to call user methods
        try {
            // Call methods that look like they can be executed
            java.lang.reflect.Method[] methods = obj.getClass().getDeclaredMethods();
            for (java.lang.reflect.Method method : methods) {
                if (method.getParameterCount() == 0 && 
                    method.getReturnType() == void.class &&
                    !method.getName().equals("main")) {
                    System.out.println("Calling method: " + method.getName());
                    method.setAccessible(true);
                    method.invoke(obj);
                }
            }
        } catch (Exception e) {
            System.out.println("Error: " + e.getMessage());
            e.printStackTrace();
        }
    }`;

                // Insert main method before the last closing brace
                if (code.includes('}')) {
                    const lastBraceIndex = code.lastIndexOf('}');
                    code = code.substring(0, lastBraceIndex) + mainMethod + '\n}';
                }

                // Ensure class is public
                if (!code.includes('public class')) {
                    code = code.replace(/class\s+(\w+)/, 'public class $1');
                }
            } else {
                // Just add a simple main method
                code = code.replace(/class\s+(\w+)/, 'public class $1');
                if (code.includes('}')) {
                    const lastBraceIndex = code.lastIndexOf('}');
                    code = code.substring(0, lastBraceIndex) +
                        '\n    public static void main(String[] args) {\n        System.out.println("Program executed successfully!");\n    }\n}';
                }
            }
            return code;
        }

        // No class found - wrap everything
        console.log('🔄 [DEBUG] Wrapping code in Main class');

        if (analysis.hasMainMethod) {
            // Just add class wrapper
            code = `public class Main {\n${code}\n}`;
        } else {
            // Wrap in class with main method
            code = `public class Main {\n    public static void main(String[] args) {\n${code}\n    }\n}`;
        }

        return code;
    }

    function executeCode(ws, code, lang) {
        console.log('🔧 [DEBUG] executeCode called with:', {
            lang: lang,
            codeLength: code.length,
            first50Chars: code.substring(0, 50)
        });

        const processedCode = wsAutoInjectFlush(code, lang);
        console.log('🔄 [DEBUG] Code processed for language:', lang);

        if (processedCode !== code) {
            console.log('📝 [DEBUG] Code was modified. Changes:');
            const originalLines = code.split('\n');
            const processedLines = processedCode.split('\n');

            for (let i = 0; i < Math.max(originalLines.length, processedLines.length); i++) {
                if (originalLines[i] !== processedLines[i]) {
                    console.log(`Line ${i + 1}:`);
                    console.log(`  Original: ${originalLines[i] || ''}`);
                    console.log(`  Modified: ${processedLines[i] || ''}`);
                }
            }
        }

        cleanupTempFiles();
        tempFiles = [];

        const timestamp = Date.now();
        let filename, command, args;

        currentJavaClassName = 'Main';

        // ADD DEBUG LOGS FOR EACH LANGUAGE
        switch (lang) {
            case 'C':
                console.log('🔵 [DEBUG] Processing C code');
                filename = path.join(tempDir, `code-${timestamp}.c`);
                fs.writeFileSync(filename, processedCode);
                tempFiles.push(filename);
                console.log('📝 [DEBUG] C file created:', filename);

                const executable = path.join(tempDir, `code-${timestamp}.exe`);
                tempFiles.push(executable);

                // Use full path if Node still can't find gcc by name
                command = 'gcc';
                args = [filename, '-o', executable];
                console.log('⚙️ [DEBUG] C compile command:', command, args);
                break;

            case 'Cpp':
                console.log('🔵 [DEBUG] Processing C++ code');
                filename = path.join(tempDir, `code-${timestamp}.cpp`);
                fs.writeFileSync(filename, processedCode);
                tempFiles.push(filename);
                console.log('📝 [DEBUG] C++ file created:', filename);

                const cppExecutable = path.join(tempDir, `code-${timestamp}.exe`);
                tempFiles.push(cppExecutable);

                command = 'g++';
                args = [filename, '-o', cppExecutable];
                console.log('⚙️ [DEBUG] C++ compile command:', command, args);
                break;

            case 'Python':
                console.log('🐍 [DEBUG] Processing Python code');
                filename = path.join(tempDir, `code-${timestamp}.py`);
                fs.writeFileSync(filename, code);
                tempFiles.push(filename);
                console.log('📝 [DEBUG] Python file created:', filename);

                // Use standard command names for cross-platform compatibility
                command = os.platform() === 'win32' ? 'python' : 'python3';
                // Use -u flag for unbuffered output (immediate output display)
                args = ['-u', filename];
                console.log('⚙️ [DEBUG] Python execute command:', command, args);
                break;

            case 'Java':
                console.log('☕ [DEBUG] Processing Java code');
                const fixedJavaCode = fixJavaCode(code);
                const classNameMatch = fixedJavaCode.match(/class\s+(\w+)/);
                currentJavaClassName = classNameMatch ? classNameMatch[1] : 'Main';
                console.log('📛 [DEBUG] Java class name:', currentJavaClassName);

                filename = path.join(tempDir, `${currentJavaClassName}.java`);
                fs.writeFileSync(filename, fixedJavaCode);
                tempFiles.push(filename);
                console.log('📝 [DEBUG] Java file created:', filename);

                const classFile = path.join(tempDir, `${currentJavaClassName}.class`);
                tempFiles.push(classFile);

                command = 'javac';
                args = [filename];
                console.log('⚙️ [DEBUG] Java compile command:', command, args);
                break;

            default:
                console.log('❌ [DEBUG] Unsupported language:', lang);
                ws.send(JSON.stringify({
                    type: 'output',
                    data: 'Unsupported language\r\n'
                }));
                return;
        }

        // Compile the code first for compiled languages
        if (lang === 'C' || lang === 'Cpp' || lang === 'Java') {
            console.log('🔨 [DEBUG] Starting compilation for:', lang);
            const compileProcess = spawn(command, args, {
                cwd: tempDir,
                stdio: ['pipe', 'pipe', 'pipe']
            });

            let compileOutput = '';
            let compileError = '';

            compileProcess.stdout.on('data', (data) => {
                compileOutput += data.toString();
                console.log('📤 [DEBUG] Compile stdout:', data.toString());
            });

            compileProcess.stderr.on('data', (data) => {
                compileError += data.toString();
                console.log('📤 [DEBUG] Compile stderr:', data.toString());
            });

            compileProcess.on('close', (compileCode) => {
                console.log('🔒 [DEBUG] Compilation finished with code:', compileCode);
                console.log('📊 [DEBUG] Compile output:', compileOutput);
                console.log('❌ [DEBUG] Compile errors:', compileError);

                if (compileCode !== 0) {
                    const errorMessage = compileError || compileOutput || `Compilation failed with code ${compileCode}`;
                    console.log('💥 [DEBUG] Compilation failed:', errorMessage);
                    ws.send(JSON.stringify({
                        type: 'output',
                        data: '\x1b[31m✗ Compilation failed:\x1b[0m\r\n' + errorMessage + '\r\n'
                    }));
                    ws.send(JSON.stringify({
                        type: 'exit',
                        data: compileCode
                    }));
                    setTimeout(() => cleanupTempFiles(), 1000);
                    return;
                }

                console.log('✅ [DEBUG] Compilation successful');

                // Execute the compiled code
                let executeCommand, executeArgs = [];

                if (lang === 'C' || lang === 'Cpp') {
                    executeCommand = path.join(tempDir, `code-${timestamp}.exe`);
                    executeArgs = [];
                } else if (lang === 'Java') {
                    // Use the stored Java class name for execution
                    executeCommand = 'java';
                    executeArgs = ['-cp', tempDir, currentJavaClassName];
                }

                ws.send(JSON.stringify({
                    type: 'output',
                    data: '\x1b[32m✓ Compilation successful!\x1b[0m\r\n\r\n'
                }));

                runProcess(executeCommand, executeArgs);
            });

            compileProcess.on('error', (error) => {
                console.error('💥 [DEBUG] Compilation process error:', {
                    error: error.message,
                    code: error.code,
                    command: command,
                    args: args
                });
                ws.send(JSON.stringify({
                    type: 'output',
                    data: `\x1b[31mCompilation error: ${error.message}\x1b[0m\r\n`
                }));
                ws.send(JSON.stringify({
                    type: 'exit',
                    data: 1
                }));
            });
        } else {
            // For Python - ADD DEBUG LOGS HERE
            console.log('🚀 [DEBUG] Direct execution for Python');
            runProcess(command, args);
        }

        function runProcess(cmd, args) {
            console.log('🎯 [DEBUG] runProcess called with:', { cmd, args });

            // For Windows executables (compiled C/C++), use shell: true to ensure proper console handling
            // But NOT for Python/Java interpreters - they handle I/O fine without shell
            const isCompiledExe = os.platform() === 'win32' &&
                cmd.endsWith('.exe') &&
                !cmd.includes('python') &&
                !cmd.includes('java');

            let spawnCmd = cmd;
            let spawnArgs = args;
            const spawnOptions = {
                cwd: tempDir,
                stdio: ['pipe', 'pipe', 'pipe']
            };

            // On Windows, use shell ONLY for compiled executables (C/C++ .exe files)
            // Python and Java interpreters work fine without shell mode
            if (isCompiledExe) {
                spawnOptions.shell = true;
                // Escape the command path and combine with args
                const escapedCmd = `"${cmd.replace(/"/g, '\\"')}"`;
                spawnCmd = escapedCmd + (args.length > 0 ? ' ' + args.map(a => `"${a.replace(/"/g, '\\"')}"`).join(' ') : '');
                spawnArgs = [];
                console.log('🔧 [DEBUG] Using shell mode for compiled executable, combined command:', spawnCmd);
            } else {
                console.log('🔧 [DEBUG] Using direct spawn (no shell) for interpreter');
            }

            process = spawn(spawnCmd, spawnArgs, spawnOptions);

            console.log('✅ [DEBUG] Process spawned successfully, PID:', process.pid);
            console.log('🔍 [DEBUG] Process streams:', {
                hasStdout: !!process.stdout,
                hasStderr: !!process.stderr,
                hasStdin: !!process.stdin,
                stdoutReadable: process.stdout ? process.stdout.readable : false,
                stderrReadable: process.stderr ? process.stderr.readable : false
            });

            // IMPORTANT: Send program_running immediately so frontend can accept input
            // This is critical for programs that wait for input before producing output (C/C++ scanf/cin)
            ws.send(JSON.stringify({
                type: 'program_running'
            }));
            console.log('📢 [DEBUG] Sent program_running signal - frontend can now accept input');

            // Set stdout to unbuffered mode for immediate output
            if (process.stdout) {
                process.stdout.setEncoding('utf8');
                // Ensure the stream is readable
                process.stdout.setDefaultEncoding('utf8');
            }
            if (process.stderr) {
                process.stderr.setEncoding('utf8');
                process.stderr.setDefaultEncoding('utf8');
            }

            // Add error handlers for streams
            process.stdout.on('error', (err) => {
                console.error('💥 [DEBUG] STDOUT stream error:', err);
            });

            process.stderr.on('error', (err) => {
                console.error('💥 [DEBUG] STDERR stream error:', err);
            });

            process.stdout.on('data', (data) => {
                const output = data.toString();
                console.log('📤 [DEBUG] Process stdout:', output);
                ws.send(JSON.stringify({
                    type: 'output',
                    data: output
                }));
                // Also send program_running on each output to keep frontend ready for more input
                ws.send(JSON.stringify({
                    type: 'program_running'
                }));
            });

            process.stderr.on('data', (data) => {
                const error = data.toString();
                console.log('📤 [DEBUG] Process stderr:', error);
                ws.send(JSON.stringify({
                    type: 'output',
                    data: '\x1b[31m' + error + '\x1b[0m'
                }));
            });

            process.stdin.on('error', (err) => {
                console.error('💥 [DEBUG] STDIN error:', err);
            });

            process.on('error', (error) => {
                console.error('💥 [DEBUG] Process spawn error:', {
                    error: error.message,
                    code: error.code,
                    cmd: cmd,
                    args: args
                });
                ws.send(JSON.stringify({
                    type: 'output',
                    data: `\x1b[31mProcess error: ${error.message}\x1b[0m\r\n`
                }));
            });

            process.on('close', (code) => {
                console.log('🔒 [DEBUG] Process closed with exit code:', code);
                const exitMessage = code === 0 ?
                    '\x1b[32m✓ Program completed successfully\x1b[0m\r\n' :
                    `\x1b[33mProgram finished with exit code: ${code}\x1b[0m\r\n`;

                ws.send(JSON.stringify({
                    type: 'output',
                    data: exitMessage
                }));
                ws.send(JSON.stringify({
                    type: 'exit',
                    data: code
                }));
                process = null;
                setTimeout(() => cleanupTempFiles(), 2000);
            });
        }
    }

    function cleanupTempFiles() {
        tempFiles.forEach(file => {
            try {
                if (fs.existsSync(file)) {
                    fs.unlinkSync(file);
                    console.log(`Cleaned up temp file: ${file}`);
                }
            } catch (e) {
                if (e.code === 'EPERM' || e.code === 'EBUSY') {
                    // File might still be in use, try again later
                    console.log(`File ${file} is busy, will retry cleanup`);
                    setTimeout(() => {
                        try {
                            if (fs.existsSync(file)) {
                                fs.unlinkSync(file);
                                console.log(`Retry cleanup successful: ${file}`);
                            }
                        } catch (retryError) {
                            console.error(`Failed to cleanup ${file} on retry:`, retryError);
                        }
                    }, 3000);
                } else {
                    console.error(`Error cleaning up temp file ${file}:`, e);
                }
            }
        });
        tempFiles = [];
    }
});

// AI Provider Setup
let currentGroqKeyIndex = 0;

app.post('/api/ai/generate', async (req, res) => {
    try {
        const { prompt, context, mode, image } = req.body;

        const keysString = process.env.GROQ_API_KEYS || process.env.GROQ_API_KEY || '';
        if (!keysString) {
            return res.status(500).json({ error: 'The assistant is not set up on this server yet.' });
        }
        const keys = keysString.split(',').map(k => k.trim()).filter(k => k);
        if (keys.length === 0) {
            return res.status(500).json({ error: 'The assistant is not set up on this server yet.' });
        }

        let systemInstruction = "";
        if (mode === 'frontend') {
            systemInstruction = "You are an expert frontend developer AI assistant directly integrated into a Web Playground. The user will provide their current HTML, CSS, and JS code as context. Answer their questions, provide UI/UX improvements, or generate code. Return code wrapped in markdown blocks.";
        } else {
            systemInstruction = "You are an expert software engineer AI assistant directly integrated into an IDE. The user will provide their current C, C++, Java, Python, or JS code as context. Answer their questions, debug their code, or write code for them. Return code wrapped in markdown blocks.";
        }

        let userPrompt = prompt || 'Recreate this UI design exactly.';
        if (image && mode === 'frontend') {
            userPrompt += `\n\nIMPORTANT: Recreate the UI design in this screenshot/image. Generate the complete HTML and CSS code to implement this exact visual design. Wrap the files in markdown code blocks. DO NOT just transcribe or describe the image; generate the actual code files (e.g., <!-- index.html --> and <!-- style.css -->).`;
        } else if (image) {
            userPrompt += `\n\nIMPORTANT: Analyze the image contents to help with the code. DO NOT transcribe or describe the image; write the actual code.`;
        }

        const fullPrompt = `CURRENT CODE CONTEXT:\n${context || 'No code provided.'}\n\nUSER PROMPT:\n${userPrompt}`;

        const messages = [
            { role: 'system', content: systemInstruction }
        ];

        if (image && image.data && image.mimeType) {
            messages.push({
                role: 'user',
                content: [
                    { type: 'text', text: fullPrompt },
                    {
                        type: 'image_url',
                        image_url: {
                            url: `data:${image.mimeType};base64,${image.data}`
                        }
                    }
                ]
            });
        } else {
            messages.push({
                role: 'user',
                content: fullPrompt
            });
        }

        let streamResult;
        let success = false;
        let lastError = null;

        const startIndex = currentGroqKeyIndex;
        for (let i = 0; i < keys.length; i++) {
            const attemptIndex = (startIndex + i) % keys.length;
            const apiKey = keys[attemptIndex];
            console.log(`[AI] Attempting AI generation with Groq API Key index: ${attemptIndex}`);

            const primaryModel = image ? "meta-llama/llama-4-scout-17b-16e-instruct" : "llama-3.3-70b-versatile";
            const fallbackModel = image ? "meta-llama/llama-4-scout-17b-16e-instruct" : "llama-3.1-8b-instant";

            try {
                const groq = new Groq({ apiKey });

                try {
                    console.log(`[AI] Calling Groq with primary model: ${primaryModel}`);
                    streamResult = await groq.chat.completions.create({
                        messages: messages,
                        model: primaryModel,
                        temperature: 0.7,
                        max_completion_tokens: 8192,
                        stream: true
                    });
                    success = true;
                    currentGroqKeyIndex = (attemptIndex + 1) % keys.length;
                    console.log(`[AI] Successfully started generation with key index: ${attemptIndex} and model: ${primaryModel}`);
                    break;
                } catch (streamError) {
                    console.warn(`[AI] ${primaryModel} failed with key index ${attemptIndex}, attempting fallback to ${fallbackModel}:`, streamError.message);

                    streamResult = await groq.chat.completions.create({
                        messages: messages,
                        model: fallbackModel,
                        temperature: 0.7,
                        max_completion_tokens: 8192,
                        stream: true
                    });
                    success = true;
                    currentGroqKeyIndex = (attemptIndex + 1) % keys.length;
                    console.log(`[AI] Successfully started generation with fallback model: ${fallbackModel} and key index: ${attemptIndex}`);
                    break;
                }
            } catch (err) {
                console.error(`[AI] Error with API Key index ${attemptIndex}:`, err.message || err);
                lastError = err;
            }
        }

        if (!success) {
            throw lastError || new Error("All configured Groq API keys failed.");
        }

        // Set up SSE streaming headers (only when we successfully got the streamResult)
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();

        // Consume the stream inside its own try-catch so mid-stream
        // parsing failures (e.g. "Failed to parse stream") are caught
        // gracefully instead of crashing the Node process.
        try {
            for await (const chunk of streamResult) {
                const chunkText = chunk.choices[0]?.delta?.content || '';
                if (chunkText) {
                    res.write(`data: ${JSON.stringify({ token: chunkText })}\r\n\r\n`);
                    if (res.flush) res.flush();
                }
            }

            res.write(`data: ${JSON.stringify({ done: true })}\r\n\r\n`);
            res.end();
        } catch (streamError) {
            console.error('[AI] Stream consumption error (server kept alive):', streamError.message || streamError);
            const streamErrMsg = `AI stream error: ${streamError.message || 'Unknown error'}`;
            try {
                res.write(`data: ${JSON.stringify({ error: streamErrMsg })}\r\n\r\n`);
                res.end();
            } catch (writeErr) {
                console.error('[AI] Failed to write stream error to client:', writeErr.message);
            }
        }


    } catch (error) {
        console.error('AI Generation Error:', error);
        let errorMessage = 'Failed to generate AI response. ';
        if (error.status === 429) {
            errorMessage = 'API Rate limit exceeded. Try again in a minute.';
        } else if (error.message) {
            errorMessage += error.message;
        }
        if (res.headersSent) {
            res.write(`data: ${JSON.stringify({ error: errorMessage })}\n\n`);
            res.end();
        } else {
            res.status(500).json({ error: errorMessage });
        }
    }
});

app.get('*', (req, res) => {
    sendSite(res, 404); // the page itself says that nothing is here
});

// Global exception handlers to prevent background promise/stream parsing errors from crashing Node
process.on('uncaughtException', (err) => {
    console.error('💥 [Uncaught Exception] Server kept alive. Error:', err.message || err, err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('💥 [Unhandled Rejection] Server kept alive. Reason:', reason);
});

startServer();