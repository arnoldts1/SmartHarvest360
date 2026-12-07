import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Brand } from "../components/ui.jsx";
import { supabase } from "../services/supabase.js";

export function Login({ resetPassword = false, session = null, initialError = "" }) {
  const navigate = useNavigate();
  const [view, setView] = useState("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    if (!resetPassword) setView("sign-in");
  }, [resetPassword]);

  const clearFeedback = () => {
    setError("");
    setNotice("");
  };

  const submit = async (event) => {
    event.preventDefault();
    clearFeedback();
    if (!supabase) {
      setError("Authentication is unavailable. Check the Supabase configuration and try again.");
      return;
    }
    if ((view === "sign-up" || resetPassword) && password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (resetPassword) {
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) setError(authError.message);
        else {
          setPassword("");
          setConfirmPassword("");
          setResetComplete(true);
          setNotice("Your password has been updated.");
        }
      } else if (view === "sign-up") {
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` }
        });
        if (authError) setError(authError.message);
        else if (!data.session) setNotice("Check your inbox for a confirmation link to finish creating your account.");
      } else if (view === "forgot") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`
        });
        if (authError) setError(authError.message);
        else setNotice("If an account exists for that email, a password reset link is on its way.");
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) setError(authError.message);
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : String(authError));
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    clearFeedback();
    if (!supabase) {
      setError("Authentication is unavailable. Check the Supabase configuration and try again.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` }
      });
      if (authError) setError(authError.message);
      else if (!data.url) setError("Google sign-in could not be started. Confirm that the Google provider is enabled in Supabase.");
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : String(authError));
    } finally {
      setBusy(false);
    }
  };

  const mode = resetPassword ? "reset" : view;
  const titles = {
    "sign-in": ["Welcome back", "Monitor storage conditions in real time."],
    "sign-up": ["Create your account", "Get started with SmartHarvest 360."],
    forgot: ["Reset your password", "We’ll email you a secure password reset link."],
    reset: ["Choose a new password", "Create a new password for your account."]
  };
  const [title, description] = titles[mode];

  if (resetPassword && !session) {
    return (
      <main className="login-page">
        <section className="login-card">
          <Brand large />
          <h1>Reset link unavailable</h1>
          <p>This password reset link is invalid or has expired. Request a new link to continue.</p>
          {initialError && <div className="form-error" role="alert">{initialError}</div>}
          <button className="primary-button" onClick={() => navigate("/login")}>Back to sign in</button>
        </section>
      </main>
    );
  }

  if (resetComplete) {
    return (
      <main className="login-page">
        <section className="login-card">
          <Brand large />
          <h1>Password updated</h1>
          <p className="form-success" role="status">{notice}</p>
          <button className="primary-button" onClick={() => navigate("/dashboard", { replace: true })}>Continue to dashboard</button>
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <Brand large />
        <h1>{title}</h1>
        <p>{description}</p>
        {!resetPassword && view === "sign-in" && (
          <>
            <button className="google-button" type="button" onClick={signInWithGoogle} disabled={busy}>
              <span className="google-mark" aria-hidden="true">G</span>
              Continue with Google
            </button>
            <div className="auth-divider"><span>or continue with email</span></div>
          </>
        )}
        <form onSubmit={submit}>
          {mode !== "reset" && <label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>}
          {mode !== "forgot" && <label>Password<input type="password" autoComplete={mode === "reset" ? "new-password" : mode === "sign-up" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>}
          {(mode === "sign-up" || mode === "reset") && <label>Confirm password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>}
          {error && <div className="form-error" role="alert">{error}</div>}
          {notice && <div className="form-success" role="status">{notice}</div>}
          <button className="primary-button" disabled={busy}>
            {busy ? "Please wait…" : mode === "sign-up" ? "Create account" : mode === "forgot" ? "Send reset link" : mode === "reset" ? "Update password" : "Sign in"}
          </button>
        </form>
        {!resetPassword && (
          <div className="auth-links">
            {view === "sign-in" && (
              <>
                <button type="button" className="auth-link" onClick={() => { clearFeedback(); setView("forgot"); }}>Forgot password?</button>
                <span>New to SmartHarvest? <button type="button" className="auth-link" onClick={() => { clearFeedback(); setView("sign-up"); }}>Create an account</button></span>
              </>
            )}
            {view !== "sign-in" && <button type="button" className="auth-link" onClick={() => { clearFeedback(); setView("sign-in"); }}>Back to sign in</button>}
          </div>
        )}
        {resetPassword && notice && <button type="button" className="auth-link reset-back-link" onClick={() => navigate("/dashboard", { replace: true })}>Continue to dashboard</button>}
      </section>
    </main>
  );
}

export function AuthCallback({ session, ready, error }) {
  const navigate = useNavigate();
  const [callbackError, setCallbackError] = useState("");

  useEffect(() => {
    if (!ready) return;
    if (session) {
      navigate("/dashboard", { replace: true });
      return;
    }
    const params = new URLSearchParams(window.location.search);
    setCallbackError(params.get("error_description") || error || "We couldn’t complete sign-in. Please try again.");
  }, [error, navigate, ready, session]);

  return (
    <main className="login-page">
      <section className="login-card">
        <Brand large />
        {!ready ? (
          <>
            <h1>Completing sign-in</h1>
            <p>Verifying your SmartHarvest 360 session…</p>
            <div className="auth-loading" role="status"><span />Please wait</div>
          </>
        ) : (
          <>
            <h1>Sign-in incomplete</h1>
            <p className="form-error" role="alert">{callbackError}</p>
            <button className="primary-button" onClick={() => navigate("/login", { replace: true })}>Back to sign in</button>
          </>
        )}
      </section>
    </main>
  );
}
