import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { useAction } from "./configuration-hooks";

function Harness({
  call,
  onSessionExpired,
}: {
  call: () => Promise<unknown>;
  onSessionExpired: () => void;
}) {
  const action = useAction(onSessionExpired);
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void action.run("configuration.update", {}, call, () => {})
        }
      >
        run
      </button>
      {action.uncertain ? <span>uncertain</span> : null}
      {action.message ? <span>{action.message}</span> : null}
    </>
  );
}

it("forgets an uncertain configuration write before reporting an expired Session", async () => {
  const expired = vi.fn();
  const call = vi
    .fn()
    .mockRejectedValue(new AuthRequestError("会话已失效", { status: 401 }));
  render(<Harness call={call} onSessionExpired={expired} />);
  fireEvent.click(screen.getByRole("button", { name: "run" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByText("uncertain")).toBeNull();
  expect(screen.queryByText("会话已失效")).toBeNull();
});
