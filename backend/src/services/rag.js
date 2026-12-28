import { ChatOpenAI } from "@langchain/openai";
import { search } from "./vectorStore.js";

function toText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : (part.text ?? "")))
      .join("");
  }
  return String(content ?? "");
}

export async function askQuestion(repo, question, topK = 5) {
  const docs = await search(repo, question, topK);

  if (!docs.length) {
    return {
      answer:
        "No indexed content was found for this repo. Index it first, then try again.",
      sources: [],
    };
  }

  const context = docs
    .map((doc) => `File: ${doc.metadata.path}\n${doc.pageContent}`)
    .join("\n\n");

  const llm = new ChatOpenAI({ model: "gpt-4o-mini" });
  const response = await llm.invoke(
    `Answer using this repo context only.\n\n${context}\n\nQuestion: ${question}`,
  );

  return {
    answer: toText(response.content),
    sources: [...new Set(docs.map((doc) => doc.metadata.path).filter(Boolean))],
  };
}

/**
 * Streaming variant of askQuestion.
 * Calls onSources(sources) once retrieval finishes, then onToken(text)
 * for every chunk the LLM produces. Resolves with the full answer.
 */
export async function streamQuestion(
  repo,
  question,
  { onSources, onToken, signal, topK = 5 } = {},
) {
  const docs = await search(repo, question, topK);

  if (!docs.length) {
    const answer =
      "No indexed content was found for this repo. Index it first, then try again.";
    onSources?.([]);
    onToken?.(answer);
    return { answer, sources: [] };
  }

  const sources = [
    ...new Set(docs.map((doc) => doc.metadata.path).filter(Boolean)),
  ];
  onSources?.(sources);

  const context = docs
    .map((doc) => `File: ${doc.metadata.path}\n${doc.pageContent}`)
    .join("\n\n");

  const llm = new ChatOpenAI({ model: "gpt-4o-mini", streaming: true });
  const stream = await llm.stream(
    `Answer using this repo context only.\n\n${context}\n\nQuestion: ${question}`,
    { signal },
  );

  let answer = "";
  for await (const chunk of stream) {
    const text = toText(chunk.content);
    if (!text) continue;
    answer += text;
    onToken?.(text);
  }

  return { answer, sources };
}
