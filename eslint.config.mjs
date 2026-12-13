export default [
  {
    // frontend/ has its own eslint.config.mjs and lint script, which
    // `npm run check` runs separately; eslint 10's nearest-config lookup would
    // otherwise lint it from the root run too, which needs frontend/node_modules.
    // The root lint must not walk sibling sdlc implementer worktrees under
    // .claude/worktrees/, which are full repository copies.
    ignores: ['frontend/', '.claude/worktrees/'],
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
    },
  },
];
