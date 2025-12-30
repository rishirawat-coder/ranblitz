const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
    },
    rules: {
      'no-unused-vars': 'off',
      'no-empty': 'off'
    }
  },
  {
    files: [
      '**/*.test.js',
      '**/*.spec.js',
      'tests/**/*.js',
      'src/**/tests/**/*.js'
    ],
    languageOptions: {
      globals: {
        ...globals.jest
      }
    }
  }
];
