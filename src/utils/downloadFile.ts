/**
 * 触发浏览器下载一段文本（壁纸 HTML、调试日志等都走这里）。
 * 创建/回收 object URL 与临时锚点收在一处，业务组件不再写裸 DOM。
 */
export function downloadTextFile(name: string, content: string | Blob, mimeType = 'text/plain'): void {
    const blob = typeof content === 'string' ? new Blob([content], {type: mimeType}) : content;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
