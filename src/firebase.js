import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyBqHoMkSeOUlq6Rb_oO-u9rSa3hCLn8rfo',
  authDomain: 'baki-khata-ac45f.firebaseapp.com',
  projectId: 'baki-khata-ac45f',
  storageBucket: 'baki-khata-ac45f.firebasestorage.app',
  messagingSenderId: '814017558601',
  appId: '1:814017558601:web:350def575ea6efcbbae798'
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Offline-first: data is cached on the device; writes queue and sync automatically when online.
// If the browser blocks IndexedDB (private window, old browser) it falls back to memory cache instead of crashing.
let _db;
try {
  _db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch (e) {
  console.warn('Persistent cache unavailable, using memory cache', e);
  _db = initializeFirestore(app, { localCache: memoryLocalCache() });
}
export const db = _db;
