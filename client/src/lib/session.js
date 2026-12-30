import { useSyncExternalStore } from "react";

// The login key lives in the `token` cookie, as before, so people stay signed in
const read = () => document.cookie.match(/(?:^|; )token=([^;]*)/)?.[1] ?? null;
export const getToken = () => {
  const raw = read();
  return raw ? decodeURIComponent(raw) : null;
};
export function setToken(token) {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = `token=${encodeURIComponent(token)}; path=/; max-age=${7 * 86400}; samesite=lax${secure}`;
}
const dropToken = () => (document.cookie = "token=; path=/; max-age=0");

/** Talks to the server. Throws an Error with a readable message, and `status`, when it says no. */
export async function api(path, { method = "GET", body, token = getToken(), headers } = {}) {
  let answer;
  try {
    answer = await fetch(path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Could not reach CodeStream. Check your connection and try again.");
  }
  const text = await answer.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* some limits answer in plain text */
  }
  if (!answer.ok) throw Object.assign(new Error(data?.error || data?.message || (text.length < 160 && !text.startsWith("<") ? text : "") || "Something went wrong. Please try again."), { status: answer.status, data });
  return data;
}

let state = { ready: false, user: null };
const listeners = new Set();
const set = (next) => {
  state = next;
  listeners.forEach((l) => l());
};
let asking = null;

export function checkSession() {
  if (!getToken()) {
    if (!state.ready || state.user) set({ ready: true, user: null });
    return Promise.resolve(null);
  }
  asking ??= api("/verify-token")
    .then(({ user }) => {
      set({ ready: true, user });
      return user;
    })
    .catch((error) => {
      // Only a refused key signs someone out; a sleeping server does not
      if (error.status === 401 || error.status === 403) dropToken();
      set({ ready: true, user: null });
      return null;
    })
    .finally(() => (asking = null));
  return asking;
}

export async function signIn(token) {
  setToken(token);
  return checkSession();
}

export async function signOut() {
  await api("/logout", { method: "POST" }).catch(() => {});
  dropToken();
  set({ ready: true, user: null });
}

/** After the account is gone there is nothing to tell the server */
export function forgetSession() {
  dropToken();
  set({ ready: true, user: null });
}

// Google sends people back with the key in the address; take it out before anything else reads it
export function takeTokenFromAddress() {
  const url = new URL(location.href);
  const token = url.searchParams.get("token");
  if (!token || url.pathname.startsWith("/reset-password")) return;
  setToken(token);
  url.searchParams.delete("token");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
}

export const useSession = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
export const loginPath = (back) => `/login?redirect=${encodeURIComponent(back)}`;
/** Only pages of this site: a link from outside must not send people elsewhere after signing in */
export const safePath = (path, fallback = null) => (path && /^\/(?![/\\])/.test(path) ? path : fallback);
