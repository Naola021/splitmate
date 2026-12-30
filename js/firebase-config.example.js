/**
 * SplitMate Firebase Configuration Template
 *
 * To enable real multi-device cloud sync via Firebase Authentication + Cloud Firestore:
 *   1. Create a Firebase project at https://console.firebase.google.com
 *   2. Enable Authentication -> Email/Password
 *   3. Create a Cloud Firestore database and deploy firestore.rules:
 *        npx -y firebase-tools@latest deploy --only firestore:rules,auth
 *   4. Copy this file to js/firebase-config.js (gitignored) and paste your web app keys.
 *   5. Reload SplitMate — it will automatically switch to Firebase Cloud Sync!
 */

export const FIREBASE_CONFIG = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
  appId: 'YOUR_APP_ID',
};
