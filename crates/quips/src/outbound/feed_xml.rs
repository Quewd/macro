//! A small element tree over RSS and Atom feeds. Elements are matched by
//! local name (`media:thumbnail` is `thumbnail`), as feeds vary their prefixes.

use quick_xml::{Reader, escape::resolve_predefined_entity, events::Event};

/// One element: its local name, its text, and its child elements.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Element {
    /// Local name, without a namespace prefix.
    pub name: String,
    /// Its attributes by local name, values unescaped.
    pub attributes: Vec<(String, String)>,
    /// Concatenated text directly inside the element, entities resolved.
    pub text: String,
    /// Child elements, in document order.
    pub children: Vec<Element>,
}

/// The response was not well-formed XML.
#[derive(Debug, thiserror::Error)]
#[error("malformed feed: {0}")]
pub struct MalformedXml(pub String);

impl Element {
    /// The first child with this local name.
    pub fn child(&self, name: &str) -> Option<&Element> {
        self.children.iter().find(|child| child.name == name)
    }

    /// Every child with this local name.
    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Element> + 'a {
        self.children.iter().filter(move |child| child.name == name)
    }

    /// The first descendant with this local name, depth first.
    pub fn find(&self, name: &str) -> Option<&Element> {
        self.children
            .iter()
            .find_map(|child| (child.name == name).then_some(child).or_else(|| child.find(name)))
    }

    /// The value of the attribute with this local name.
    pub fn attribute(&self, name: &str) -> Option<&str> {
        self.attributes
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }

    /// The trimmed text of the first child with this local name.
    pub fn child_text(&self, name: &str) -> Option<&str> {
        self.child(name)
            .map(|child| child.text.trim())
            .filter(|text| !text.is_empty())
    }
}

/// Parses a document into its root element.
pub fn parse(document: &str) -> Result<Element, MalformedXml> {
    let mut reader = Reader::from_str(document);
    let mut stack: Vec<Element> = vec![Element::default()];
    let malformed = |error: &dyn std::fmt::Display| MalformedXml(error.to_string());
    loop {
        match reader.read_event().map_err(|e| malformed(&e))? {
            Event::Start(start) => stack.push(opened(&start)?),
            Event::Empty(empty) => {
                let element = opened(&empty)?;
                top(&mut stack)?.children.push(element);
            }
            Event::End(_) => {
                if stack.len() < 2 {
                    return Err(MalformedXml("unbalanced end tag".into()));
                }
                let done = stack.pop().ok_or_else(|| MalformedXml("unbalanced".into()))?;
                top(&mut stack)?.children.push(done);
            }
            Event::Text(text) => {
                let decoded = text.decode().map_err(|e| malformed(&e))?;
                top(&mut stack)?.text.push_str(&decoded);
            }
            Event::CData(data) => {
                let decoded = data.decode().map_err(|e| malformed(&e))?;
                top(&mut stack)?.text.push_str(&decoded);
            }
            Event::GeneralRef(reference) => {
                let resolved = match reference.resolve_char_ref().map_err(|e| malformed(&e))? {
                    Some(c) => c.to_string(),
                    None => {
                        // Feeds often carry HTML entities (`&nbsp;`): keep them as text.
                        let name = reference.decode().map_err(|e| malformed(&e))?;
                        resolve_predefined_entity(&name)
                            .map(str::to_owned)
                            .unwrap_or_else(|| if name == "nbsp" { " ".to_owned() } else { format!("&{name};") })
                    }
                };
                top(&mut stack)?.text.push_str(&resolved);
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if stack.len() != 1 {
        return Err(MalformedXml("unclosed element".into()));
    }
    stack
        .pop()
        .and_then(|document| document.children.into_iter().next())
        .ok_or_else(|| MalformedXml("empty document".into()))
}

fn opened(tag: &quick_xml::events::BytesStart<'_>) -> Result<Element, MalformedXml> {
    let mut attributes = Vec::new();
    for attribute in tag.attributes() {
        let attribute = attribute.map_err(|error| MalformedXml(error.to_string()))?;
        let value = attribute
            .normalized_value(quick_xml::XmlVersion::Implicit1_0)
            .map_err(|error| MalformedXml(error.to_string()))?;
        attributes.push((local(attribute.key.local_name().as_ref()), value.into_owned()));
    }
    Ok(Element {
        name: local(tag.local_name().as_ref()),
        attributes,
        ..Element::default()
    })
}

fn top(stack: &mut [Element]) -> Result<&mut Element, MalformedXml> {
    stack
        .last_mut()
        .ok_or_else(|| MalformedXml("unbalanced".into()))
}

fn local(name: &[u8]) -> String {
    String::from_utf8_lossy(name).into_owned()
}
