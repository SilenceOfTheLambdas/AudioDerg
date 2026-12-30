import full from "../../src-tauri/icons/logo.svg";
import small from "../../src-tauri/icons/logo-small.svg";

export function Logo({ size }: { size: number }) {
  return <img src={size <= 48 ? small : full} width={size} height={size} alt="" className="shrink-0" />;
}
