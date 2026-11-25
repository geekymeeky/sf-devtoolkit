import 'fake-indexeddb/auto';
import { installChrome } from './chromeMock.js';

globalThis.window = globalThis; // legacy 1.4.0 crypto fixture uses window.crypto
installChrome();
