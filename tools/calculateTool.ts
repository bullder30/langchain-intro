import { tool } from "@langchain/core/tools";
import { z } from "zod";

export const calculateTool = tool(
  async ({ a, b, operation }) => {
    switch (operation) {
      case "add":
        return a + b;
      case "sub":
        return a - b;
      case "mul":
        return a * b;
      case "div":
        if (b === 0) throw new Error("Division par zéro");
        return a / b;
      default:
        throw new Error("Opération inconnue");
    }
  },
  {
    name: "calculate",
    description: "Effectue un calcul mathématique simple",
    schema: z.object({
      a: z.number(),
      b: z.number(),
      operation: z.enum(["add", "sub", "mul", "div"]),
    }),
  }
);
