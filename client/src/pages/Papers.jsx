import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { scrollToTarget } from "../lib/scroll";
import "./Papers.css";

const Mail = () => <a className="link" href="mailto:samhithbasa12@gmail.com">samhithbasa12@gmail.com</a>;
const UL = ({ of }) => <ul>{of.map((t) => <li key={t}>{t}</li>)}</ul>;

const PRIVACY = [
  ["What we collect", <><p>What you give us when you use CodeStream:</p><UL of={["Your email address and your password. The password is stored only as a bcrypt hash, never as you typed it.", "If you sign in with Google: your name, email address and profile picture.", "Programs, web projects and apps you save, with the images and fonts you upload.", "What the apps you publish write into their database.", "Messages you send through the contact page."]} /></>],
  ["What we use it for", <UL of={["Running the code editor and the web playground, and keeping your work.", "Signing you in and keeping the service secure.", "Sending you sign-up codes, links to reset your password and answers to your messages."]} />],
  ["How it is protected", <UL of={["Passwords are hashed with bcrypt.", "The keys and database addresses of your apps are stored encrypted.", "Signing in gives your browser a key that expires after 7 days.", "Data is stored in MongoDB Atlas and travels over HTTPS.", "The number of attempts to sign in or to request codes is limited."]} />],
  ["Services we rely on", <><UL of={["MongoDB Atlas stores the data.", "Google handles signing in with Google, if you choose it.", "Gmail API, Brevo or Resend deliver our emails.", "Groq answers questions to the AI assistant. Your question, any picture you attach and the code in the editor are sent to it when you press Send.", "Render hosts the site."]} /><p>They have privacy policies of their own.</p></>],
  ["Sharing and visibility", <UL of={["A program you share can be read by anyone who has its link.", "A web project that you save or publish can be opened by anyone who has its link.", "Programs you save without sharing are visible only to you.", "What you write stays yours."]} />],
  ["What is kept in your browser", <p>A cookie with the key that keeps you signed in, for up to 7 days. Your browser also keeps your last draft in each editor and your choice of light or dark colours, so they are there when you return.</p>],
  ["How long we keep it", <p>Until you delete your account. You can do that on your <Link className="link" viewTransition to="/profile">profile</Link> at any time, and your programs, projects, uploaded files and shared links are deleted with it.</p>],
  ["Changes to this policy", <p>We may update this policy from time to time. We will tell you about important changes by email or on the site.</p>],
  ["Contact", <p>Questions about your data? Write to <Mail />.</p>],
];
const TERMS = [
  ["Accepting these terms", <p>By using CodeStream IDE you agree to these terms. If you do not agree, please do not use the service.</p>],
  ["Your account", <><p>Give correct information when you create an account. You are responsible for:</p><UL of={["keeping your password to yourself", "what happens under your account", "telling us at once if someone else has used it"]} /><p>You can sign in with email and password, or with Google.</p></>],
  ["Your work", <UL of={["The code and projects you create belong to you. We do not claim them.", "You allow us to store them and to show them to you and to the people you share them with.", "Anything you share or publish can be seen by anyone who has its link."]} />],
  ["Fair use", <><p>Please do not:</p><UL of={["use the service for anything illegal or harmful", "upload or run malware or other harmful code", "use the work of others without the right to do so", "try to disrupt, break into or overload the service", "share offensive content", "pretend to be someone else"]} /></>],
  ["What the service offers", <><UL of={["A code editor that runs C, C++, Java and Python, with a terminal for input and output.", "A web playground for HTML, CSS and JavaScript with a live preview.", "An App studio for pages with a server and a database.", "Saving, sharing and publishing your work."]} /><p>We may change, pause or end any part of it at any time.</p></>],
  ["Limits", <UL of={["Uploaded images and fonts can have up to 10 MB each.", "The number of codes, password links and sign-in attempts is limited.", "We may set further limits to keep the service available to everyone."]} />],
  ["Ending an account", <><p>We may suspend or close an account that breaks these terms, abuses the service or endangers its security.</p><p>You can delete your account at any time, and all your data with it.</p></>],
  ["Liability", <><p>CodeStream IDE is provided “as is”, without warranties. We are not liable for:</p><UL of={["indirect, incidental or consequential damages", "lost data, code or projects, so please keep a copy of important work", "interruptions of the service", "errors in compiling or in the results of a program"]} /></>],
  ["Privacy", <p>Our <Link className="link" viewTransition to="/privacy">privacy policy</Link> is part of these terms. It explains what we collect and why.</p>],
  ["Changes to these terms", <p>We may change these terms. If you keep using the service after a change, the new terms apply. We will tell you about important changes by email.</p>],
  ["Contact", <p>Questions about these terms? Write to <Mail />.</p>],
];

function Paper({ title, date, intro, parts }) {
  const [at, setAt] = useState(0);
  const line = useRef(null);
  const page = useRef(null);
  useEffect(() => {
    document.title = `${title}, CodeStream IDE`;
    const heads = [...page.current.querySelectorAll("h2")];
    const read = () => {
      const box = page.current.getBoundingClientRect();
      line.current.style.transform = `scaleX(${Math.max(0, Math.min(1, -box.top / Math.max(1, box.height - window.innerHeight)))})`;
      setAt(Math.max(0, heads.findLastIndex((h) => h.getBoundingClientRect().top < window.innerHeight * 0.35)));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [title]);
  return (
    <div className="wrap paper" ref={page}>
      <span className="read-line" ref={line} aria-hidden="true" />
      <h1>{title}</h1><p className="lead">{intro}</p><p className="when">Last changed on {date}</p>
      <div className="paper-cols">
        <nav aria-label="Contents"><ol>{parts.map(([t], i) => <li key={t}><a href={`#part-${i}`} aria-current={i === at ? "true" : undefined} onClick={(e) => (e.preventDefault(), scrollToTarget(document.getElementById(`part-${i}`)))}>{t}</a></li>)}</ol></nav>
        <div>{parts.map(([t, body], i) => <section key={t} id={`part-${i}`}><h2>{t}</h2>{body}</section>)}</div>
      </div>
    </div>
  );
}
export const Privacy = () => <Paper title="Privacy" date="30 December 2026" intro="What CodeStream knows about you, why, and how to remove it." parts={PRIVACY} />;
export const Terms = () => <Paper title="Terms of service" date="30 December 2026" intro="The rules for using CodeStream, for you and for us." parts={TERMS} />;
