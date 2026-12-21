import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', '@react-three/*', '@/features/*', '@/app/*', '@/ui/*'],
              message: 'src/core doit rester du TypeScript pur (voir CLAUDE.md).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/!(core)/**/*.{ts,tsx}', 'src/*.{ts,tsx}', 'tools/**/*.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
