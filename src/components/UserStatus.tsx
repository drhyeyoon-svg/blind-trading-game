"use client";

export default function UserStatus() {
  const handleLoginClick = () => {
    console.info("Google login will be added later.");
    window.alert("Google login will be added later.");
  };

  return (
    <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
      <span className="text-sm font-medium text-slate-600">Guest</span>
      <button
        type="button"
        onClick={handleLoginClick}
        className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
      >
        Login
      </button>
    </div>
  );
}
