import { useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAddTaskComment } from "@/hooks/useTaskLifecycle";
import { COMMENT_MAX, commentSyncLabel, type TaskComment } from "@/lib/fulfillment/taskLifecycle";
import { formatDateTime, fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { InlineError } from "./badges";

interface Props {
  clientId: string | undefined;
  taskId: string;
  /** Comments already on the task, oldest first. Undefined while they are loading or could not be loaded. */
  comments: TaskComment[] | undefined;
}

/** The comments on a task and a box to add one. Each comment says whether it has reached ClickUp. */
export function TaskComments({ clientId, taskId, comments }: Props) {
  const bodyId = useId();
  const hintId = useId();
  const [body, setBody] = useState("");
  // One key per written comment: a second try of the same text reuses it, so it cannot be posted twice.
  const key = useRef<string | null>(null);
  const add = useAddTaskComment(clientId);
  const trimmed = body.trim();
  const ready = trimmed.length > 0 && trimmed.length <= COMMENT_MAX && !add.isPending;

  const change = (value: string) => {
    if (value !== body) key.current = null;
    setBody(value);
    if (add.isError) add.reset();
  };

  const post = () => {
    if (!ready) return;
    key.current ??= crypto.randomUUID();
    add.mutate(
      { taskId, body: trimmed, idempotencyKey: key.current },
      {
        onSuccess: () => {
          key.current = null;
          setBody("");
          toast.success("Comment saved. It is waiting to be sent to ClickUp.");
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      {comments &&
        (comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No comments yet.</p>
        ) : (
          <ul className="space-y-2" aria-label="Comments on this task">
            {comments.map((comment) => (
              <li key={comment.id} className="min-w-0 space-y-1 rounded-md border p-3 text-sm">
                <p className="whitespace-pre-wrap break-words">{comment.body}</p>
                <p className="text-xs text-muted-foreground">
                  {comment.author} · {formatDateTime(comment.at)} · {commentSyncLabel(comment.syncState)}
                </p>
              </li>
            ))}
          </ul>
        ))}

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          post();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor={bodyId}>Add a comment</Label>
          <Textarea
            id={bodyId}
            value={body}
            onChange={(event) => change(event.target.value)}
            rows={3}
            maxLength={COMMENT_MAX}
            aria-describedby={hintId}
            disabled={add.isPending}
          />
          <p id={hintId} className="text-xs text-muted-foreground">
            Your comment is saved here first, then sent to the task in ClickUp.
          </p>
        </div>
        {add.isError && <InlineError message={fulfillmentErrorMessage(add.error)} />}
        <Button type="submit" size="sm" disabled={!ready}>
          {add.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          Post comment
        </Button>
      </form>
    </div>
  );
}
