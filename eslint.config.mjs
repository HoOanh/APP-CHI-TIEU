import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Chiều phụ thuộc: app → features → server/components/lib. Xem mục "Cấu trúc src" trong AGENTS.md.
  {
    files: ["src/features/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", {
        patterns: [{ group: ["@/app/**"], message: "features không được import từ app." }],
      }],
    },
  },
  {
    files: ["src/features/**/*.tsx", "src/components/**/*.tsx"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", {
        patterns: [
          { group: ["@/app/**"], message: "Không import từ app." },
          { group: ["@/server/**"], allowTypeImports: true, message: "Giao diện chỉ được import type từ server; dữ liệu đi qua /api." },
        ],
      }],
    },
  },
  {
    files: ["src/lib/**", "src/server/**", "src/hooks/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", {
        patterns: [
          { group: ["@/app/**", "@/features/**", "**/features/**"], message: "Phần dùng chung không được phụ thuộc vào một tính năng." },
        ],
      }],
    },
  },
  {
    files: ["src/components/ui/**", "src/components/shared/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", {
        patterns: [
          { group: ["@/app/**", "@/features/**", "**/features/**"], message: "Phần dùng chung không được phụ thuộc vào một tính năng." },
          { group: ["@/server/**"], allowTypeImports: true, message: "Giao diện chỉ được import type từ server; dữ liệu đi qua /api." },
        ],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
