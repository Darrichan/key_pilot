"use client";

import { FormEvent, useEffect, useState } from "react";

export default function LoginPage() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" }).then((response) => {
      if (response.ok) window.location.replace(safeReturnTo());
    }).catch(() => undefined);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "登录失败");
      window.location.replace(safeReturnTo());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "登录失败，请稍后重试");
      setSubmitting(false);
    }
  }

  return <main className="login-page">
    <section className="login-brand-panel">
      <div className="login-brand"><div className="brand-mark"><span>K</span></div><div><strong>KeyPilot</strong><small>授权中心</small></div></div>
      <div className="login-message"><span>SECURE LICENSE CONTROL</span><h1>让每一次授权<br/>都有迹可循</h1><p>多项目隔离、设备签名与实时风控，为桌面和移动客户端提供统一授权入口。</p></div>
      <div className="login-security"><i>✓</i><div><strong>HTTPS 安全连接</strong><small>管理员会话使用加密 Cookie 保存</small></div></div>
    </section>
    <section className="login-form-panel">
      <form className="login-card" onSubmit={submit}>
        <div className="login-mobile-brand"><div className="brand-mark"><span>K</span></div><strong>KeyPilot</strong></div>
        <span className="eyebrow">ADMIN CONSOLE</span>
        <h2>欢迎回来</h2>
        <p>登录后管理项目、卡密和授权设备</p>
        <label>用户名<div className="login-input"><span>人</span><input name="username" autoComplete="username" defaultValue="admin" required autoFocus /></div></label>
        <label>密码<div className="login-input"><span>锁</span><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required /><button type="button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? "隐藏" : "显示"}</button></div></label>
        {error && <div className="login-error" role="alert">{error}</div>}
        <button className="login-submit" disabled={submitting}>{submitting ? "正在安全登录…" : "登录管理后台"}</button>
        <div className="login-foot"><span><i />安全连接</span><small>连续失败会暂时锁定登录</small></div>
      </form>
    </section>
  </main>;
}

function safeReturnTo() {
  const value = new URLSearchParams(window.location.search).get("return_to");
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/";
}
