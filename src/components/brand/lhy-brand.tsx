"use client"

import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import Image from "next/image"

const UPSTREAM_REPOSITORY = "https://github.com/Asai2080/asui-canvas"
const UPSTREAM_LICENSE = `${UPSTREAM_REPOSITORY}/blob/main/LICENSE`
const UPSTREAM_VERSION = "2.1.3"
const SOURCE_COMMIT = "5e11c353b47fe82bdc9962bf4658005fdc873b38"

export function LhyBrand() {
  const [aboutOpen, setAboutOpen] = useState(false)
  const titleId = useId()
  const descriptionId = useId()
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!aboutOpen) return

    const previousFocus = document.activeElement as HTMLElement | null
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAboutOpen(false)
    }

    window.addEventListener("keydown", handleKeyDown)
    window.requestAnimationFrame(() => closeButtonRef.current?.focus())
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      previousFocus?.focus()
    }
  }, [aboutOpen])

  const aboutDialog = aboutOpen
    ? createPortal(
        <div
          className="lhy-about-backdrop"
          onPointerDown={() => setAboutOpen(false)}
        >
          <section
            className="lhy-about-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <header className="lhy-about-header">
              <div className="lhy-about-identity">
                <Image src="/brand/logo-badge.png" alt="" width={48} height={48} />
                <div>
                  <p className="lhy-about-kicker">本地品牌版</p>
                  <h2 id={titleId}>LHY Canvas</h2>
                </div>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="lhy-about-close"
                aria-label="关闭关于窗口"
                onClick={() => setAboutOpen(false)}
              >
                ×
              </button>
            </header>

            <p id={descriptionId} className="lhy-about-summary">
              面向个人与内部内容创作的本地 AI 图像画布。生成、批注和版本迭代都在同一个工作区完成。
            </p>

            <dl className="lhy-about-facts">
              <div>
                <dt>本地版本</dt>
                <dd>LHY Canvas 1.0</dd>
              </div>
              <div>
                <dt>上游版本</dt>
                <dd>Asui Canvas {UPSTREAM_VERSION}</dd>
              </div>
              <div>
                <dt>源码基线</dt>
                <dd title={SOURCE_COMMIT}>{SOURCE_COMMIT.slice(0, 12)}</dd>
              </div>
              <div>
                <dt>运行地址</dt>
                <dd>localhost:3001</dd>
              </div>
            </dl>

            <div className="lhy-about-attribution">
              <p>基于 Asui Canvas 构建，原项目采用 MIT License。</p>
              <div className="lhy-about-links">
                <a href={UPSTREAM_REPOSITORY} target="_blank" rel="noreferrer">
                  查看原项目
                </a>
                <a href={UPSTREAM_LICENSE} target="_blank" rel="noreferrer">
                  查看许可证
                </a>
              </div>
            </div>
          </section>
        </div>,
        document.body
      )
    : null

  return (
    <>
      <button
        type="button"
        className="lhy-brand-control"
        aria-label="关于 LHY Canvas"
        aria-haspopup="dialog"
        aria-expanded={aboutOpen}
        onClick={() => setAboutOpen(true)}
      >
        <span className="lhy-brand-badge" aria-hidden="true">
          <Image src="/brand/logo-badge.png" alt="" width={30} height={30} />
        </span>
        <span className="lhy-brand-copy">
          <strong>LHY Canvas</strong>
          <small>LOCAL STUDIO</small>
        </span>
      </button>
      {aboutDialog}
    </>
  )
}
