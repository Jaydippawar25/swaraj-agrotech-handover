import './clock-skew';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

if (!getApps().length) {
  let credential;
  
  if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    credential = cert({
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      // Handle newline characters in the private key string correctly
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    });
  }

  initializeApp({
    // M6.2 D5: firebase-admin rejects `credential: undefined`, so the key is passed
    // only when it exists; without it the SDK uses its default (emulator-only work).
    ...(credential ? { credential } : {}),
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'demo-swaraj-agrotech',
    // M6.2 CR-1 (plan F7): new projects name the default bucket
    // `<project>.firebasestorage.app`, older ones `<project>.appspot.com`, so the
    // name comes from the environment rather than being derived.
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  });
}

const db = getFirestore();
const auth = getAuth();

// Use emulator if specified
if (process.env.FIRESTORE_EMULATOR_HOST) {
  db.settings({
    host: process.env.FIRESTORE_EMULATOR_HOST,
    ssl: false,
  });
}

/**
 * The Storage bucket for uploaded images (M6.2 CR-1). Resolved on each call, so
 * nothing touches Storage until an upload is actually made. A missing bucket
 * name throws an error with `code: "storage_not_configured"` instead of failing
 * somewhere inside the Storage client.
 */
function bucket() {
  const name = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!name) {
    throw Object.assign(
      new Error('Storage is not configured: NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is not set.'),
      { code: 'storage_not_configured' }
    );
  }
  return getStorage().bucket(name);
}

export { auth, db, FieldValue, Timestamp, bucket };
