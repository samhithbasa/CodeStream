import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/playfair-display/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./styles/theme.css";
import "./styles/chrome.css";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Outlet, RouterProvider, ScrollRestoration, createBrowserRouter, useLocation, useNavigation } from "react-router-dom";
import Bar, { Foot } from "./ui/Bar";
import { Feedback } from "./ui/feedback";
import WithOffline, { Broken, OfflinePage } from "./ui/Offline";
import { keepGame, openedOffline } from "./lib/offline";
import { settleScroll, startSmoothScroll } from "./lib/scroll";
import { checkSession, takeTokenFromAddress } from "./lib/session";

takeTokenFromAddress();
checkSession();
keepGame();

function Shell() {
  const { state } = useNavigation();
  return (
    <>
      {state === "loading" && <div className="loading" />}
      <WithOffline><Outlet /></WithOffline>
      {/* A page opened directly always has the key "default", so its own address tells it apart */}
      <ScrollRestoration getKey={(l) => (l.key === "default" ? l.pathname : l.key)} />
      <Feedback />
    </>
  );
}

/** Pages that are read and scrolled; the two editors fill the window and manage themselves */
function Reading() {
  const { pathname } = useLocation();
  useEffect(() => startSmoothScroll(), []);
  useEffect(() => {
    const id = requestAnimationFrame(settleScroll);
    return () => cancelAnimationFrame(id);
  }, [pathname]);
  return (
    <>
      <Bar />
      <main><Outlet /></main>
      {!["/login", "/reset-password", "/reset-success"].includes(pathname) && <Foot />}
    </>
  );
}

// Every page is its own download, fetched only when it is opened
const page = (load, name = "default") => async () => ({ Component: (await load())[name] });
const offlineRoutes = [
  { path: "/app/:address/*", hydrateFallbackElement: <div />, lazy: page(() => import("./pages/Wake")) },
  { path: "*", element: <OfflinePage /> },
];
const router = createBrowserRouter(openedOffline() ? offlineRoutes : [
  {
    element: <Shell />,
    hydrateFallbackElement: <div />,
    errorElement: <Broken />,
    children: [
      {
        element: <Reading />,
        children: [
          { path: "/", lazy: page(() => import("./pages/Home")) },
          { path: "/features", lazy: page(() => import("./pages/Features")) },
          { path: "/login", lazy: page(() => import("./pages/Login")) },
          { path: "/reset-password", lazy: page(() => import("./pages/Reset")) },
          { path: "/reset-success", lazy: page(() => import("./pages/Reset"), "ResetDone") },
          { path: "/profile", lazy: page(() => import("./pages/Profile")) },
          { path: "/shared/:id", lazy: page(() => import("./pages/Shared")) },
          { path: "/help", lazy: page(() => import("./pages/Help")) },
          { path: "/contact", lazy: page(() => import("./pages/Contact")) },
          { path: "/privacy", lazy: page(() => import("./pages/Papers"), "Privacy") },
          { path: "/terms", lazy: page(() => import("./pages/Papers"), "Terms") },
          { path: "/admin", lazy: page(() => import("./pages/Admin")) },
          { path: "*", lazy: page(() => import("./pages/NotFound")) },
        ],
      },
      { path: "/editor", lazy: page(() => import("./pages/Editor")) },
      { path: "/frontend-editor", lazy: page(() => import("./pages/Playground")) },
      { path: "/studio", lazy: page(() => import("./pages/Studio")) },
      { path: "/play", lazy: page(() => import("./pages/Wake"), "Play") },
      { path: "/app/:address/*", lazy: page(() => import("./pages/Wake")) },
    ],
  },
]);

createRoot(document.getElementById("root")).render(<RouterProvider router={router} />);
