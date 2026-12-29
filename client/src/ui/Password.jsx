import { useState } from "react";
import { Eye, EyeOff } from "./icons";

export default function Password({ id, label, hint, error, onShown, ...rest }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label} {hint && <span className="hint">{hint}</span>}</label>
      <div className="with-eye">
        <input id={id} className="input" type={shown ? "text" : "password"} aria-invalid={Boolean(error)} {...rest} />
        <button type="button" className="icon-btn" aria-label={shown ? "Hide the password" : "Show the password"} onMouseDown={(e) => e.preventDefault()} onClick={() => (setShown(!shown), onShown?.(!shown))}>{shown ? <EyeOff size={19} /> : <Eye size={19} />}</button>
      </div>
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}
