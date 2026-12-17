import { defineInstructions } from "eve/instructions";
import content from "../RULES.md?raw";

// All three roles compile the same system instructions, independent of skill selection.
export default defineInstructions({ role: "system", content });
