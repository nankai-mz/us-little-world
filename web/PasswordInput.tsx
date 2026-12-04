import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput({ iconToggle, ...props }: Omit<ComponentProps<"input">, "type"> & { iconToggle?: boolean }) {
  const [visible, setVisible] = useState(false);
  const ToggleIcon = visible ? EyeOff : Eye;
  return (
    <span className="password-input">
      <input {...props} type={visible ? "text" : "password"} />
      <button type="button" className="text-button" aria-label={visible ? "隐藏密码" : "显示密码"}
        aria-pressed={visible} onClick={() => setVisible((value) => !value)}>
        {iconToggle ? <ToggleIcon size={20} aria-hidden="true" /> : (visible ? "隐藏" : "显示")}
      </button>
    </span>
  );
}
