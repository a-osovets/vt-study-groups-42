import js from '@eslint/js';
import ts from 'typescript-eslint';
import globals from 'globals';
import react from 'eslint-plugin-react';
import { defineConfig } from 'eslint/config';

export default defineConfig(
  { ignores: ['dist/**', 'data/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: globals.node },
    rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }] },
  },
  {
    files: ['src/**/*.tsx'], plugins: { react },
    languageOptions: { globals: globals.browser },
    rules: { 'react/jsx-key': 'error', 'react/jsx-no-undef': 'error' },
  },
);
