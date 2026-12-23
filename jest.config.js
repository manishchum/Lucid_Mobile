module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/src"],
  testMatch: ["**/__tests__/**/*.test.ts"],
  // Pure-logic tests only: transform with the Expo preset, but without the app's
  // reanimated plugin (babel.config.js) which is irrelevant here.
  transform: {
    "^.+\\.(t|j)sx?$": [
      "babel-jest",
      { configFile: false, babelrc: false, presets: ["babel-preset-expo"] },
    ],
  },
};
