import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto'; // before the data layer below, which binds to IndexedDB on import
import { beforeEach } from 'vitest';
import { clearPeekCache } from './db/repo';

// Screens paint the last rows read; a test must never see rows left by the one before it.
beforeEach(() => clearPeekCache());
