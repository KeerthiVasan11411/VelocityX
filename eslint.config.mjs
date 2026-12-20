import js from "@eslint/js";
import globals from "globals";

export default [
    {
        ignores: [
            "node_modules/**",
            "dist/**",
            "public/**",
            "backups/**"
        ]
    },

    {
        files: ["src/**/*.js", "server/**/*.js", "tools/**/*.js"],

        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",

            globals: {
                ...globals.browser,
                ...globals.node
            }
        },

        rules: {
            ...js.configs.recommended.rules,

            "no-unused-vars": [
                "warn",
                {
                    args: "none",
                    caughtErrors: "none",
                    ignoreRestSiblings: true
                }
            ],

            "no-unreachable": "error",
            "no-duplicate-imports": "warn",
            "no-useless-assignment": "warn",
            "no-useless-return": "warn",
            "no-empty": [
                "warn",
                {
                    allowEmptyCatch: true
                }
            ],
            "no-console": "off",
            "no-debugger": "error",
            "prefer-const": "warn"
        }
    }
];