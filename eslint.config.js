import reactPlugin from 'eslint-plugin-react';
import hooksPlugin from 'eslint-plugin-react-hooks';

export default [
  // Generated output (coverage HTML report, builds).
  { ignores: ['coverage/**', 'dist/**', 'dist-firefox/**'] },
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': hooksPlugin,
    },
    languageOptions: {
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        document: 'readonly',
        window: 'readonly',
        navigator: 'readonly',
        chrome: 'readonly',
        localStorage: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        console: 'readonly',
        crypto: 'readonly',
        performance: 'readonly',
        URL: 'readonly',
        Blob: 'readonly',
        atob: 'readonly',
        confirm: 'readonly',
        fetch: 'readonly',
        Uint8Array: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
        DOMException: 'readonly',
        TextEncoder: 'readonly',
        TextDecoder: 'readonly',
        getComputedStyle: 'readonly',
        Event: 'readonly',
        KeyboardEvent: 'readonly',
        MouseEvent: 'readonly',
        CustomEvent: 'readonly',
        HTMLElement: 'readonly',
        HTMLTextAreaElement: 'readonly',
        clearTimeout: 'readonly',
        structuredClone: 'readonly',
        location: 'readonly',
        history: 'readonly',
        alert: 'readonly',
        prompt: 'readonly',
        FileReader: 'readonly',
        AbortController: 'readonly',
        Response: 'readonly',
        Headers: 'readonly',
        Request: 'readonly',
        Node: 'readonly',
        indexedDB: 'readonly',
        IDBKeyRange: 'readonly',
        btoa: 'readonly',
        URLSearchParams: 'readonly',
        DOMParser: 'readonly',
        XMLSerializer: 'readonly',
        queueMicrotask: 'readonly',
        matchMedia: 'readonly',
        Image: 'readonly',
        File: 'readonly',
        FormData: 'readonly',
        MutationObserver: 'readonly',
        ResizeObserver: 'readonly',
        IntersectionObserver: 'readonly',
        globalThis: 'readonly',
        CSS: 'readonly',
        self: 'readonly',
        Worker: 'readonly',
        CompressionStream: 'readonly',
        Int32Array: 'readonly',
      }
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...hooksPlugin.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
      'react-hooks/exhaustive-deps': 'warn',
      // Catches references to names that don't exist (e.g. a helper left behind when
      // code moves between files) before they become runtime crashes.
      'no-undef': 'error',
      
      // Disable overly strict new React 19 / experimental rules for this legacy codebase
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/error-boundaries': 'off',
      'react-hooks/refs': 'off'
    },
  },
];
