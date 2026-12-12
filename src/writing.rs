//! 用同一个 GFM 解析器保留原文位置。富文本不认识的语法作为可独立编辑的节点，
//! 标记只存在于本模块调用 GFM 读写器的过程中，不进入编辑器、剪贴板或磁盘。
use markdown::{ParseOptions, mdast::Node};
use nsh_base::rich_editor::{
    extensions::{ExtensionManager, kit},
    formats::MarkdownFormat,
    model::{Fragment, Node as RichNode, Schema},
};
use nsh_core::prelude::*;
use serde_json::{Value, json};
use std::sync::OnceLock;

/// 写作模式的 Markdown 原文与富文本转换。
#[module]
pub struct WritingMarkdown;

fn schema() -> &'static Schema {
    static SCHEMA: OnceLock<Schema> = OnceLock::new();
    SCHEMA.get_or_init(|| {
        ExtensionManager::with_core(vec![kit::starter_kit(), kit::table_kit()])
            .expect("valid nsh writing schema")
            .schema()
            .clone()
    })
}

#[module]
impl WritingMarkdown {
    /// 返回每个块的富文本节点、原文与块间空白。只在无法确定文档边界时返回 null。
    pub fn prepare(source: String) -> Option<String> {
        prepare(&source).map(|doc| doc.to_string())
    }

    /// 只写发生变化的块，行内公式、引用等按原样放回，避免被转义成普通文本。
    pub fn write_block(json: String) -> Result<String, String> {
        let mut value: Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        if value["type"] == "sourceBlock" {
            return Ok(value["attrs"]["raw"].as_str().unwrap_or_default().into());
        }
        let mut raw = vec![];
        let marker = marker(&json);
        protect(&mut value, &marker, &mut raw);
        let block = RichNode::from_json(schema(), &value).map_err(|e| e.to_string())?;
        let text = MarkdownFormat::default().serialize_fragment(&Fragment::from(vec![block]));
        if raw.is_empty() {
            return Ok(text);
        }
        let mut parts = text.split(&marker);
        let mut result = parts.next().unwrap_or_default().to_owned();
        for source in raw {
            result.push_str(&source);
            result.push_str(parts.next().ok_or("lost inline Markdown")?);
        }
        if parts.next().is_some() {
            return Err("unexpected inline Markdown".into());
        }
        Ok(result)
    }
}

fn marker(source: &str) -> String {
    let mut token = "\u{e000}\u{e001}".to_owned();
    while source.contains(&token) {
        token.push('\u{e001}');
    }
    token
}

fn protect(node: &mut Value, marker: &str, raw: &mut Vec<String>) {
    if node["type"] == "sourceBlock" {
        // 粘贴或移动到引用、列表中后，特殊块也要参与原文还原。
        raw.push(node["attrs"]["raw"].as_str().unwrap_or_default().into());
        *node = json!({"type":"paragraph", "content":[{"type":"text", "text":marker}]});
    } else if node["type"] == "sourceInline" {
        raw.push(node["attrs"]["raw"].as_str().unwrap_or_default().into());
        node["type"] = json!("text");
        node["text"] = json!(marker);
        node.as_object_mut().unwrap().remove("attrs");
    } else if let Some(children) = node.get_mut("content").and_then(Value::as_array_mut) {
        for child in children {
            protect(child, marker, raw);
        }
    }
}

fn is_task(node: &Node) -> bool {
    matches!(node, Node::ListItem(item) if item.checked.is_some())
}

fn prepare(source: &str) -> Option<Value> {
    // BOM 和文档开头的空行也要逐字保留，解析 front matter 时从第一行内容开始。
    let full = source;
    let source = source.trim_start_matches(['\u{feff}', '\r', '\n']);
    let mut options = ParseOptions::gfm();
    options.constructs.frontmatter = true;
    options.constructs.math_flow = true;
    options.constructs.math_text = true;
    let root = markdown::to_mdast(source, &options).ok()?;
    let mut starts = vec![];
    for block in root.children()? {
        let mut start = |node: &Node| -> Option<()> {
            let pos = node.position()?.start.offset;
            let line = source.get(..pos)?.rfind('\n').map_or(0, |p| p + 1);
            starts.push((line, block));
            Some(())
        };
        start(block)?;
        // nsh 将普通项目和任务项目拆成不同类型的列表。
        if let Node::List(list) = block {
            for pair in list.children.windows(2) {
                if is_task(&pair[0]) != is_task(&pair[1]) {
                    start(&pair[1])?;
                }
            }
        }
    }
    if starts.is_empty() {
        return Some(json!({"prefix": "", "blocks": [{
            "text": "", "gap": full, "node": {"type":"paragraph"}
        }]}));
    }
    let prefix = full.get(..full.len() - source.len() + starts[0].0)?;
    let mut blocks = Vec::with_capacity(starts.len());
    for (i, &(start, block)) in starts.iter().enumerate() {
        let end = starts.get(i + 1).map_or(source.len(), |p| p.0);
        let segment = source.get(start..end)?;
        let last = segment.trim_end_matches([' ', '\t', '\n', '\r']).len();
        let cut = segment[last..]
            .find(['\r', '\n'])
            .map_or(segment.len(), |n| last + n);
        let (text, gap) = segment.split_at(cut);
        let mut offsets = vec![];
        let node = read_block(block, start, text, &mut offsets)
            .unwrap_or_else(|| source_block("raw", text, ""));
        blocks.push(json!({"text":text, "gap":gap, "node":node, "offsets":offsets}));
    }
    Some(json!({"prefix":prefix, "blocks":blocks}))
}

fn source_block(kind: &str, raw: &str, id: &str) -> Value {
    json!({"type":"sourceBlock","attrs":{"kind":kind,"raw":raw,"id":id}})
}

fn read_block(block: &Node, start: usize, text: &str, offsets: &mut Vec<usize>) -> Option<Value> {
    let special = match block {
        Node::Yaml(_) => Some(("yaml", "")),
        Node::Toml(_) => Some(("toml", "")),
        Node::Definition(n) => Some(("definition", n.identifier.as_str())),
        Node::FootnoteDefinition(n) => Some(("footnote", n.identifier.as_str())),
        Node::Math(_) => Some(("math", "")),
        Node::Paragraph(p)
            if p.children.len() == 1
                && matches!(p.children[0], Node::InlineMath(_))
                && text.trim().starts_with("$$") =>
        {
            Some(("math", ""))
        }
        Node::Html(_) => Some((html_kind(text), "")),
        Node::Code(c) if c.lang.as_deref() == Some("mermaid") => Some(("mermaid", "")),
        Node::Code(c) if c.meta.is_some() => Some(("code", "")),
        _ => None,
    };
    if let Some((kind, id)) = special {
        return Some(source_block(kind, text, id));
    }

    let mut stack = vec![block];
    let mut spans = vec![];
    while let Some(n) = stack.pop() {
        let pos = n.position()?;
        if pos.end.offset <= start || pos.start.offset >= start + text.len() {
            continue;
        }
        let (kind, id, label) = match n {
            Node::InlineMath(_) => ("formula", "", String::new()),
            Node::Html(_) => (html_kind(&n.to_string()), "", String::new()),
            Node::FootnoteReference(r) => ("footnoteRef", r.identifier.as_str(), String::new()),
            Node::LinkReference(r) => ("linkRef", r.identifier.as_str(), n.to_string()),
            Node::ImageReference(r) => ("imageRef", r.identifier.as_str(), r.alt.clone()),
            // 嵌套的特殊块和不能无损表示的列表、表格，仅令各自的容器局部显示原文。
            Node::Definition(_) | Node::FootnoteDefinition(_) | Node::Math(_) => return None,
            Node::Code(c) if c.meta.is_some() => return None,
            Node::List(l) if l.ordered && l.children.iter().any(is_task) => return None,
            Node::Table(t)
                if t.children.iter().any(|r| {
                    r.children()
                        .is_some_and(|cells| cells.len() > t.align.len())
                }) =>
            {
                return None;
            }
            _ => {
                if let Some(children) = n.children() {
                    stack.extend(children.iter().rev());
                }
                continue;
            }
        };
        let from = pos.start.offset.checked_sub(start)?;
        let to = pos.end.offset.checked_sub(start)?;
        let raw = text.get(from..to)?;
        if raw.contains('\n') && kind == "html" {
            return None;
        }
        spans.push((
            from,
            to,
            json!({"type":"sourceInline","attrs":{
                "kind":kind,"id":id,"label":label,"raw":raw
            }}),
        ));
    }
    let token = marker(text);
    let mut masked = String::new();
    let mut last = 0;
    let mut utf16 = 0;
    for (from, to, _) in &spans {
        let preceding = text.get(last..*from)?;
        utf16 += preceding.encode_utf16().count();
        offsets.push(utf16);
        utf16 += text.get(*from..*to)?.encode_utf16().count();
        masked.push_str(preceding);
        masked.push_str(&token);
        last = *to;
    }
    masked.push_str(text.get(last..)?);
    let fragment = MarkdownFormat::default()
        .parse_fragment(schema(), &masked)
        .ok()?;
    if fragment.child_count() != 1 {
        return None;
    }
    let mut node = fragment.child(0).to_json();
    if !spans.is_empty() {
        let mut atoms = spans.into_iter().map(|(_, _, atom)| atom);
        restore(&mut node, &token, &mut atoms)?;
        if atoms.next().is_some() {
            return None;
        }
    }
    Some(node)
}

fn html_kind(text: &str) -> &'static str {
    if text.trim_start().starts_with("<!--") && text.trim_end().ends_with("-->") {
        "comment"
    } else {
        "html"
    }
}

fn restore(node: &mut Value, token: &str, atoms: &mut impl Iterator<Item = Value>) -> Option<()> {
    if let Some(children) = node.get_mut("content").and_then(Value::as_array_mut) {
        for mut child in std::mem::take(children) {
            if let Some(value) = child["text"].as_str().filter(|s| s.contains(token)) {
                for (i, part) in value.split(token).enumerate() {
                    if i > 0 {
                        let mut atom = atoms.next()?;
                        if let Some(marks) = child.get("marks") {
                            atom["marks"] = marks.clone();
                        }
                        children.push(atom);
                    }
                    if !part.is_empty() {
                        let mut part_node = child.clone();
                        part_node["text"] = json!(part);
                        children.push(part_node);
                    }
                }
            } else {
                restore(&mut child, token, atoms)?;
                children.push(child);
            }
        }
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixed_syntax_is_local_and_round_trips() {
        let text = "\r\n---\r\ntitle: 试验\r\n---\r\n\r\n# 标题😀\r\n\r\n  * 一\r\n  * [x] 二\r\n  * 三\r\n\r\n原文 $a+b$ 与 [参考][ref] 脚注[^a]。\r\n\r\n[^a]: 说明\r\n\r\n[ref]: x.md\r\n";
        let doc = prepare(text).unwrap();
        let blocks = doc["blocks"].as_array().unwrap();
        let joined = blocks
            .iter()
            .fold(doc["prefix"].as_str().unwrap().to_owned(), |s, b| {
                s + b["text"].as_str().unwrap() + b["gap"].as_str().unwrap()
            });
        assert_eq!(joined, text);
        assert_eq!(blocks.len(), 8, "{doc}");
        assert_eq!(blocks[0]["node"]["attrs"]["kind"], "yaml");
        assert_eq!(blocks[3]["node"]["type"], "taskList");
        let para = &blocks[5]["node"];
        assert_eq!(para["content"][1]["attrs"]["kind"], "formula");
        assert_eq!(para["content"][3]["attrs"]["kind"], "linkRef");
        assert_eq!(
            WritingMarkdown::write_block(para.to_string()).unwrap(),
            blocks[5]["text"]
        );
    }

    #[test]
    fn complex_blocks_keep_the_source_and_do_not_disable_the_next_block() {
        for text in [
            "---\ntitle: 书\n---",
            "<div>保留</div>",
            "[id]: url",
            "[^1]: abc",
            "$$\na + b\n$$",
            "1. [x] done",
            "```ts title\nx\n```",
            "| 姓名 |\n| --- |\n| 小明 | 额外数据 |",
        ] {
            let doc = prepare(&format!("{text}\n\n# 书")).unwrap();
            let b = &doc["blocks"][0]["node"];
            assert_eq!(b["type"], "sourceBlock", "{text}");
            assert_eq!(WritingMarkdown::write_block(b.to_string()).unwrap(), text);
            assert_eq!(doc["blocks"][1]["node"]["type"], "heading");
        }
    }
}
