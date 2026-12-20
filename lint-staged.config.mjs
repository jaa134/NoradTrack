export default {
  "*.{js,mjs,ts,vue}": ["eslint --fix --max-warnings=0", "prettier --write"],
  "*.{css,html,json,md,yml,yaml}": "prettier --write",
};
