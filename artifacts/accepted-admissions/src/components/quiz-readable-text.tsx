import { QuizMathText } from "@/components/quiz-math-text";
import { splitQuizRichText } from "@/lib/quiz-rich-text";

const FIGURE_CLASS =
  "my-2 h-auto max-h-72 w-auto max-w-full rounded-md border bg-white object-contain sm:max-h-96";

/**
 * Tutor/admin preview of a stem, stimulus, or choice.
 * Full text, with math and recovered tables. Source strings are not rewritten.
 */
export function QuizReadableText({
  text,
  formatMath = false,
  className,
}: {
  text: string | null | undefined;
  formatMath?: boolean;
  className?: string;
}) {
  if (!text?.trim()) return null;
  const parts = splitQuizRichText(text);
  if (parts.length === 0) return null;
  return (
    <div className={`min-w-0 max-w-full space-y-2 overflow-x-auto ${className ?? ""}`} data-testid="quiz-readable-text">
      {parts.map((part, index) => {
        if (part.type === "image") {
          return (
            <img
              key={`${part.src}-${index}`}
              src={part.src}
              alt={part.alt || "Question figure"}
              className={FIGURE_CLASS}
            />
          );
        }
        if (part.type === "audio") {
          return (
            <audio key={`${part.src}-${index}`} controls preload="none" src={part.src} className="w-full" />
          );
        }
        if (part.type === "table") {
          return (
            <div key={`table-${index}`} className="max-w-full overflow-x-auto" data-testid="quiz-data-table">
              <table className="w-full min-w-[12rem] border-collapse text-left text-sm">
                <thead>
                  <tr>
                    {part.headers.map((header, headerIndex) => (
                      <th
                        key={`${header}-${headerIndex}`}
                        className="border border-border bg-muted/50 px-3 py-2 font-medium"
                      >
                        {formatMath ? <QuizMathText text={header} cell /> : header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {part.rows.map((row, rowIndex) => (
                    <tr key={`row-${rowIndex}`}>
                      {row.map((cell, cellIndex) => (
                        <td key={`${rowIndex}-${cellIndex}`} className="border border-border px-3 py-2 align-top">
                          {formatMath ? <QuizMathText text={cell} cell /> : cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const body = formatMath ? <QuizMathText text={part.value} /> : part.value;
        if (part.preformatted) {
          return (
            <pre
              key={`pre-${index}`}
              className="whitespace-pre-wrap break-words text-sm leading-relaxed"
            >
              {body}
            </pre>
          );
        }
        return (
          <p key={`text-${index}`} className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {body}
          </p>
        );
      })}
    </div>
  );
}
