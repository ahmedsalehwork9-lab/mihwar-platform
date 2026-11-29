// Allows `import data from "./x.json"` without changing tsconfig (content is validated at runtime by parseItems).
declare module "*.json" { const value: unknown; export default value; }
