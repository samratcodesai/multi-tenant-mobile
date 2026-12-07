module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // zod 4 ships `export * as name from` syntax, which the React Native preset does not transform.
  plugins: ['@babel/plugin-transform-export-namespace-from'],
}
