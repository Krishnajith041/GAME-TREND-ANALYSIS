/**
 * Firebase Authentication Service
 * Wraps email/password registration, login, logout, persistence,
 * email verification, password reset, and user profile management.
 */

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  reload,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";

const AUTH_ERROR_MAP = {
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/user-disabled": "This account has been disabled. Contact support.",
  "auth/user-not-found": "Invalid email or password.",
  "auth/wrong-password": "Invalid email or password.",
  "auth/invalid-credential": "Invalid email or password.",
  "auth/email-already-in-use": "An account with this email already exists.",
  "auth/weak-password": "Password must be at least 6 characters long (8+ recommended).",
  "auth/missing-password": "Please enter your password.",
  "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
  "auth/network-request-failed": "Network error contacting Firebase Auth. Check your connection.",
  "auth/requires-recent-login": "Please sign out and sign back in before updating sensitive account details.",
  "auth/operation-not-allowed": "Email/Password sign-in is not enabled in Firebase Console → Authentication → Sign-in method.",
  "auth/configuration-not-found": "Firebase Authentication is not configured for this project yet."
};

/**
 * Translates Firebase Auth error codes into safe user-facing messages.
 * @param {unknown} err
 * @returns {string}
 */
export function formatAuthError(err) {
  if (!err) return "Authentication error occurred.";
  const code = typeof err === "object" && err !== null ? err.code : "";
  if (code && AUTH_ERROR_MAP[code]) {
    return AUTH_ERROR_MAP[code];
  }
  const msg = typeof err === "object" && err !== null && err.message ? String(err.message) : String(err);
  return msg.replace(/^Firebase:\s*/i, "").replace(/\s*\(auth\/[^)]+\)\.?$/i, "").trim() || "Authentication failed.";
}

/**
 * Validates registration/login form inputs before calling Firebase Auth.
 */
export function validateCredentials({ email, password, requireStrongPassword = false }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const pass = String(password || "");
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }
  if (!pass) {
    throw new Error("Password is required.");
  }
  if (requireStrongPassword && pass.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  return { email: cleanEmail, password: pass };
}

/**
 * Registers a new user, sets optional displayName, and sends verification email.
 */
export async function registerWithEmail(auth, { email, password, displayName = "" }) {
  if (!auth) throw new Error("Firebase Authentication is not initialized.");
  const valid = validateCredentials({ email, password, requireStrongPassword: true });
  const cleanName = String(displayName || "").trim().slice(0, 80);

  try {
    const cred = await createUserWithEmailAndPassword(auth, valid.email, valid.password);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName });
    }
    let verificationSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationSent = true;
    } catch (verifyErr) {
      console.warn("Could not send verification email immediately:", verifyErr?.message || verifyErr);
    }
    return { user: cred.user, verificationSent };
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Signs in an existing user with email and password.
 */
export async function loginWithEmail(auth, { email, password }) {
  if (!auth) throw new Error("Firebase Authentication is not initialized.");
  const valid = validateCredentials({ email, password, requireStrongPassword: false });

  try {
    const cred = await signInWithEmailAndPassword(auth, valid.email, valid.password);
    return cred.user;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Signs out the current authenticated user.
 */
export async function logoutUser(auth) {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Sends a password reset email via Firebase Authentication.
 */
export async function requestPasswordReset(auth, email) {
  if (!auth) throw new Error("Firebase Authentication is not initialized.");
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Enter a valid email address to receive a password reset link.");
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return { email: cleanEmail };
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Resends the email verification link to the currently signed-in user.
 */
export async function resendVerification(auth) {
  if (!auth || !auth.currentUser) {
    throw new Error("Sign in first to resend the verification email.");
  }
  try {
    await sendEmailVerification(auth.currentUser);
    return true;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Reloads current user from Firebase Auth to refresh emailVerified and profile fields.
 */
export async function refreshAuthUser(auth) {
  if (!auth || !auth.currentUser) return null;
  try {
    await reload(auth.currentUser);
    return auth.currentUser;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Updates Firebase Auth displayName on current user.
 */
export async function updateAuthDisplayName(auth, displayName) {
  if (!auth || !auth.currentUser) {
    throw new Error("Sign in first to update your profile.");
  }
  const clean = String(displayName || "").trim().slice(0, 80);
  if (!clean) {
    throw new Error("Display name cannot be empty.");
  }
  try {
    await updateProfile(auth.currentUser, { displayName: clean });
    return auth.currentUser;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

/**
 * Subscribes to Firebase Auth state changes.
 */
export function subscribeAuthState(auth, callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}
