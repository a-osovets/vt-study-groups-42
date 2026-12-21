import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';

export default [
  { ignores: ['dist/**', 'data/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{mjs,js,jsx}'],
    languageOptions: { globals: globals.node, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }] },
  },
  {
    files: ['src/**/*.{js,jsx}'], plugins: { react },
    languageOptions: { globals: globals.browser },
    rules: { 'react/jsx-uses-vars': 'error', 'react/jsx-uses-react': 'error', 'react/jsx-key': 'error', 'react/jsx-no-undef': 'error' },
  },
];
