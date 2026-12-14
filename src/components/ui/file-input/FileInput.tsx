import {useEffect, useRef, type RefObject} from 'react';

export interface FileInputProps {
    /** 供调用方调用 click() 的输入框引用 */
    inputRef?: RefObject<HTMLInputElement | null>;
    /** 拿到所选文件后触发；文件输入随后被清空，便于重复选择同一文件 */
    onFiles: (files: FileList | null) => void;
    accept?: string;
    multiple?: boolean;
    /** 目录选择（webkitdirectory）；由组件挂载后补上非标准属性 */
    directory?: boolean;
}

/**
 * 隐藏的文件输入。业务代码只持有 `inputRef` 并触发选择，不直接写裸 `<input type=file>`。
 */
export function FileInput({inputRef, onFiles, accept, multiple, directory = false}: FileInputProps) {
    const internalRef = useRef<HTMLInputElement | null>(null);
    const setRef = (node: HTMLInputElement | null) => {
        internalRef.current = node;
        if (inputRef) inputRef.current = node;
    };

    /* webkitdirectory / directory 不是 React 的标准属性，挂载后显式设置 */
    useEffect(() => {
        const input = internalRef.current;
        if (!input) return;
        if (directory) {
            input.setAttribute('webkitdirectory', '');
            input.setAttribute('directory', '');
        } else {
            input.removeAttribute('webkitdirectory');
            input.removeAttribute('directory');
        }
    }, [directory]);

    return (
        <input
            ref={setRef}
            type="file"
            accept={accept}
            multiple={multiple}
            hidden
            onChange={(event) => {
                onFiles(event.currentTarget.files);
                event.currentTarget.value = '';
            }}
        />
    );
}

export default FileInput;
