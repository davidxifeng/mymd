//! 写作模式只序列化修改过的顶层块。使用与 nsh RichEditor 相同的 GFM 解析器和写入器。
use markdown::{ParseOptions, mdast::Node};
use nsh_base::rich_editor::{
    extensions::{ExtensionManager, kit},
    formats::MarkdownFormat,
    model::{Fragment, Node as RichNode, Schema},
};
use nsh_core::prelude::*;
use std::sync::OnceLock;

/// Markdown 写作模式的分块和增量写入。
#[module]
pub struct WritingMarkdown;

#[module]
impl WritingMarkdown {
    /// 第一项是文档开头的空白，其余项是各块原文（含尾随空行）。无法安全映射时用源码编辑。
    pub fn split_source(source: String) -> Option<Vec<String>> {
        let mut options = ParseOptions::gfm();
        options.constructs.frontmatter = true;
        options.constructs.math_flow = true;
        options.constructs.math_text = true;
        let root = markdown::to_mdast(&source, &options).ok()?;
        let mut stack = vec![&root];
        while let Some(node) = stack.pop() {
            match node {
                Node::Html(_)
                | Node::Definition(_)
                | Node::FootnoteDefinition(_)
                | Node::Yaml(_)
                | Node::Toml(_)
                | Node::Math(_)
                | Node::InlineMath(_) => return None,
                Node::Code(code) if code.meta.is_some() => return None,
                // RichEditor 只读取表头定义的列，避免写回时截断溢出的单元格。
                Node::Table(table)
                    if table.children.iter().any(|row| {
                        row.children()
                            .is_some_and(|cells| cells.len() > table.align.len())
                    }) =>
                {
                    return None;
                }
                // 有序任务列表在富文本中会丢失勾选状态。
                Node::List(list) if list.ordered && list.children.iter().any(is_task) => {
                    return None;
                }
                _ => {}
            }
            if let Some(children) = node.children() {
                stack.extend(children);
            }
        }

        let mut parts = Vec::new();
        let mut last = 0;
        let mut split_at = |node: &Node| -> Option<()> {
            let offset = node.position()?.start.offset;
            let start = source.get(..offset)?.rfind('\n').map_or(0, |p| p + 1);
            parts.push(source.get(last..start)?.to_string());
            last = start;
            Some(())
        };
        for block in root.children()? {
            split_at(block)?;
            // RichEditor 在普通项目和任务项目的交界处分成两个列表。
            if let Node::List(list) = block {
                for pair in list.children.windows(2) {
                    if is_task(&pair[0]) != is_task(&pair[1]) {
                        split_at(&pair[1])?;
                    }
                }
            }
        }
        parts.push(source[last..].to_string());
        if parts.len() == 1 {
            // 空文档在 RichEditor 中有一个空段落。
            parts.insert(0, String::new());
        }
        Some(parts)
    }

    /// 每次只接收一个变化的节点，包括 GFM 表格。与前端 StarterKit + TableKit 同名。
    pub fn write_block(json: String) -> Result<String, String> {
        static SCHEMA: OnceLock<Schema> = OnceLock::new();
        let schema = SCHEMA.get_or_init(|| {
            ExtensionManager::with_core(vec![kit::starter_kit(), kit::table_kit()])
                .expect("valid nsh writing schema")
                .schema()
                .clone()
        });
        let value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        let block = RichNode::from_json(schema, &value).map_err(|e| e.to_string())?;
        Ok(MarkdownFormat::default().serialize_fragment(&Fragment::from(vec![block])))
    }
}

fn is_task(node: &Node) -> bool {
    matches!(node, Node::ListItem(item) if item.checked.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn source_blocks_follow_rich_lists_and_keep_indentation_and_line_endings() {
        let source = "\r\n# 标题😀\r\n\r\n  * 一\r\n  * [x] 二\r\n  * 三\r\n\r\n    ";
        let parts = WritingMarkdown::split_source(source.into()).unwrap();
        assert_eq!(parts.concat(), source);
        assert_eq!(parts.len(), 5);
        assert_eq!(parts[3], "  * [x] 二\r\n");
    }

    #[test]
    fn unsupported_constructs_do_not_silently_disappear() {
        for text in [
            "---\ntitle: 书\n---\n# 书",
            "a <b>tag</b>",
            "[x][id]\n\n[id]: url",
            "[^1]\n\n[^1]: abc",
            "$a + b$",
            "1. [x] done",
            "```ts title\nx\n```",
            "| 姓名 |\n| --- |\n| 小明 | 额外数据 |",
        ] {
            assert!(
                WritingMarkdown::split_source(text.into()).is_none(),
                "{text}"
            );
        }
        assert!(WritingMarkdown::split_source("```md\n$1$ <p>\n```".into()).is_some());
    }
}
