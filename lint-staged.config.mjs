export default {
  // Wrap long lines before ESLint checks spacing, then tidy any rewritten imports.
  "*.{js,mjs,ts,vue}": ["prettier --write", "eslint --fix --max-warnings=0", "prettier --write"],
  "*.{css,html,json,md,yml,yaml}": "prettier --write",
};
