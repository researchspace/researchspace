/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
 * Copyright (C) 2020, © Trustees of the British Museum
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

import * as _ from 'lodash';
import * as Kefir from 'kefir';
import { Editor, RenderMarkProps, RenderBlockProps, RenderInlineProps } from 'slate-react';
import { FormControl, FormGroup } from 'react-bootstrap';
import PlaceholderPlugin from 'slate-react-placeholder';
import * as Slate from 'slate';
import isHotkey from 'is-hotkey';
import Html from 'slate-html-serializer';
import * as React from 'react';

import { Rdf } from 'platform/api/rdf';
import * as http from 'platform/api/http';
import { SparqlUtil } from 'platform/api/sparql';

import { SparqlClient } from 'platform/api/sparql';
import { Cancellation, requestAsProperty } from 'platform/api/async';
import { FileManager } from 'platform/api/services/file-manager';

import { Component } from 'platform/api/components';
import { DropArea } from 'platform/components/dnd/DropArea';
import { Draggable } from 'platform/components/dnd';
import { Spinner } from 'platform/components/ui/spinner';
import { ErrorNotification } from 'platform/components/ui/notification';

import {
  MARK,
  Block,
  schema,
  DEFAULT_BLOCK,
  Inline,
  RESOURCE_MIME_TYPE,
  EMPTY_BLOCK_JSON,
  createEmptyBlock,
} from './EditorSchema';
import { ResourceTemplateConfig } from './Config';
import { SLATE_RULES } from './Serializer';
import { Toolbar } from './Toolbar';
import { ExternalLink } from './ExternalLink';
import { InternalLink } from './InternalLink';
import * as styles from './TextEditor.scss';
import { ResourceBlock } from './ResourceBlock';
import Icon from '../ui/icon/Icon';
import { trigger } from 'platform/api/events';
import * as TextEditorEvents from './TextEditorEvents'


interface TextEditorProps {
  /**
   * Used as source id for emitted events.
   */
  id?: string;

  /**
   * Text document IRI to load.
   */
  documentIri?: string;

  /**
   * @default false
   */
  readonly?: boolean;

  /**
   * ID of the <semantic-link iri='http://help.researchspace.org/resource/Storage' class='text-link-action' target='_blank'>
   * storage</semantic-link> to load text document content.
   */
  storage: string;

  resourceTemplates: Array<ResourceTemplateConfig>

  /* file upload config */
  /**
   * SPARQL select query to generate a unique IRI for the file to be uploaded.
   * The must have exactly one projection variable *?newId* with the IRI.
   *
   * Also the query can use some variables which will be bound with values at runtime:
   * * __contextUri__ - see `contextUri` property
   * * __mediaType__ - Medai type: jpg, pdf. By default = 'auto'xw
   * * __fileName__ - Name of the file
   */
  generateIriQuery?: string

  /**
   * SPARQL construct query to generate additional meta-data which will be stored toghether with the file meta-data.
   *
   * Also the query can use some variables which will be bound with values at runtime:
   * * __contextUri__ - see `contextUri` property
   * * __resourceIri__ - IRI generated with `generateIdQuery`
   * * __mediaType__ - Medai type: jpg, pdf. By default = 'auto'
   * * __fileName__ - Name of the file
   */
  resourceQuery?: string

}

interface BlockEmbeddedState {
  resourceIri: Rdf.Iri;
  embedded: boolean;
}

interface TextEditorState {
  value: Slate.Value
  title: string
  documentIri?: string
  fileName?: string
  anchorBlock?: Slate.Block
  availableTemplates: { [objectIri: string]: ResourceTemplateConfig[] }
  blockEmbedReferences?: BlockEmbeddedState[]
  loading: boolean
  /** set when the narrative or its embeds could not be loaded */
  loadError?: any
  saving: boolean
}

const plugins = [
  {
    queries: {
      isEmptyFirstParagraph: (editor: Editor, node: Slate.Block) =>
        editor.value.document.nodes.size === 1 &&
        node.type === Block.empty &&
        node.text === ''
      ,
    },
  },
  PlaceholderPlugin({
    placeholder: 'Write your narrative',
    when: 'isEmptyFirstParagraph',
  }),
];

export class TextEditor extends Component<TextEditorProps, TextEditorState> {
  private editorRef: React.RefObject<Editor>;
  private readonly cancellation = new Cancellation();
  private templateSelection = this.cancellation.derive();
  private documentLoading = this.cancellation.derive();

  static defaultProps: Partial<TextEditorProps> = {
    resourceTemplates: [],
    storage: 'runtime',
    resourceQuery: `
      PREFIX mp: <http://www.researchspace.org/resource/system/>
      PREFIX crm: <http://www.cidoc-crm.org/cidoc-crm/>
      PREFIX crmdig: <http://www.cidoc-crm.org/extensions/crmdig/>
      PREFIX rs: <http://www.researchspace.org/ontology/>
      PREFIX lrmoo: <http://iflastandards.info/ns/lrm/lrmoo/>

      CONSTRUCT {
        ?__resourceIri__ a crm:E33_Linguistic_Object,
                lrmoo:F2_Expression.
        ?__resourceIri__ crm:P190_has_symbolic_content ?__label__ .
        ?__resourceIri__ crm:P2_has_type <http://www.researchspace.org/resource/system/vocab/resource_type/semantic_narrative> .
        ?__resourceIri__ mp:fileName ?__fileName__.
        ?__resourceIri__ mp:mediaType "text/html".
      } WHERE {
      }
    `,
    generateIriQuery: `
      SELECT ?resourceIri ?digitizationProcess ?file WHERE {
        BIND(URI(CONCAT(STR(?__contextUri__), "/", ?__fileName__)) as ?resourceIri)
        BIND(URI(CONCAT(STR(?__contextUri__), "/", ?__fileName__,"/digitization_process")) as ?digitizationProcess)
        BIND(URI(CONCAT(STR(?__contextUri__), "/", ?__fileName__,"/file")) as ?file) 

      }
    `
  };
  state: TextEditorState = {
    value: Slate.Value.fromJS({
      document: {
        nodes: [
          _.cloneDeep(EMPTY_BLOCK_JSON),
        ],
      }
    }),
    title: 'Narrative Title',
    anchorBlock: null as Slate.Block,
    availableTemplates: {},
    loading: true,
    saving: false,
    blockEmbedReferences:[]
  };

  constructor(props: TextEditorProps, context) {
    super(props, context);
    this.editorRef = React.createRef<Editor>();
    this.state.loading = !!props.documentIri;
    this.state.documentIri = props.documentIri;
  }

  private isEmptyBlockJson = (node: any): boolean =>
    node && node.object === 'block' && node.type === Block.empty

  private isEmbedBlockJson = (node: any): boolean =>
    node && node.object === 'block' && node.type === Block.embed

  private isEmptyBlockNode = (node: any): boolean =>
    node && node.object === 'block' && node.type === Block.empty

  private isEmbedBlockNode = (node: any): boolean =>
    node && node.object === 'block' && node.type === Block.embed

  private ensureDropTargetBlocksInJson = (value: any): any => {
    const nodes = value && value.document && value.document.nodes;

    if (!Array.isArray(nodes)) {
      return value;
    }

    const normalisedNodes = [];
    const pushEmptyIfNeeded = () => {
      if (!this.isEmptyBlockJson(_.last(normalisedNodes))) {
        normalisedNodes.push(_.cloneDeep(EMPTY_BLOCK_JSON));
      }
    };

    if (nodes.length === 0) {
      normalisedNodes.push(_.cloneDeep(EMPTY_BLOCK_JSON));
    } else {
      nodes.forEach(node => {
        if (this.isEmbedBlockJson(node)) {
          pushEmptyIfNeeded();
        }

        normalisedNodes.push(node);

        if (this.isEmbedBlockJson(node)) {
          pushEmptyIfNeeded();
        }
      });

      if (!this.isEmptyBlockJson(_.first(normalisedNodes))) {
        normalisedNodes.unshift(_.cloneDeep(EMPTY_BLOCK_JSON));
      }

      if (!this.isEmptyBlockJson(_.last(normalisedNodes))) {
        normalisedNodes.push(_.cloneDeep(EMPTY_BLOCK_JSON));
      }
    }

    value.document.nodes = normalisedNodes;
    return value;
  }

  private needsDropTargetBlocksInValue = (value: Slate.Value): boolean => {
    const nodes = value.document.nodes;

    if (!nodes || nodes.size === 0) {
      return true;
    }

    if (!this.isEmptyBlockNode(nodes.first()) || !this.isEmptyBlockNode(nodes.last())) {
      return true;
    }

    for (let i = 0; i < nodes.size; i++) {
      const node = nodes.get(i);

      if (this.isEmbedBlockNode(node)) {
        const previousNode = i > 0 ? nodes.get(i - 1) : null;
        const nextNode = i < nodes.size - 1 ? nodes.get(i + 1) : null;

        if (!this.isEmptyBlockNode(previousNode) || !this.isEmptyBlockNode(nextNode)) {
          return true;
        }
      }
    }

    return false;
  }

  private ensureDropTargetBlocksInValue = (value: Slate.Value): Slate.Value => {
    if (!this.needsDropTargetBlocksInValue(value)) {
      return value;
    }

    return Slate.Value.fromJS(
      this.ensureDropTargetBlocksInJson(value.toJSON())
    );
  }

  private ensureDropTargetBlocksInEditor = (editor: Editor) => {
    const { document } = editor.value;
    const nodes = document.nodes;
    const insertionIndexes = [];

    if (!nodes || nodes.size === 0) {
      insertionIndexes.push(0);
    } else {
      if (!this.isEmptyBlockNode(nodes.first())) {
        insertionIndexes.push(0);
      }

      for (let i = 0; i < nodes.size; i++) {
        const node = nodes.get(i);

        if (this.isEmbedBlockNode(node)) {
          const previousNode = i > 0 ? nodes.get(i - 1) : null;
          const nextNode = i < nodes.size - 1 ? nodes.get(i + 1) : null;

          if (!this.isEmptyBlockNode(previousNode)) {
            insertionIndexes.push(i);
          }

          if (!this.isEmptyBlockNode(nextNode)) {
            insertionIndexes.push(i + 1);
          }
        }
      }

      if (!this.isEmptyBlockNode(nodes.last())) {
        insertionIndexes.push(nodes.size);
      }
    }

    _.uniq(insertionIndexes)
      .sort((a, b) => b - a)
      .forEach(index => editor.insertNodeByKey(document.key, index, createEmptyBlock()));
  }

  private removeEmptyBlocksFromJson = (value: Slate.Value): any => {
    const json = value.toJSON();
    const nodes = json && json.document && json.document.nodes;

    if (!Array.isArray(nodes)) {
      return json;
    }

    json.document.nodes = nodes.filter(node => !this.isEmptyBlockJson(node));
    return json;
  }

  onChange = ({ value }: { value: Slate.Value }) => {
    this.setState({ value: this.ensureDropTargetBlocksInValue(value) });
  }

  // + drag and drop
  getTypes = (iri: Rdf.Iri) => {
    return SparqlClient.select(
      `SELECT DISTINCT ?type WHERE { <${iri.value}> a ?type}`
    ).map(
      res => res.results.bindings.map(b => b['type'])
    );
  }

  findTemplatesForResource = (iri: Rdf.Iri) => {
    return this.getTypes(iri).map(
      types => this.props.resourceTemplates.filter(
        c => c.type === 'any' || _.find(types, t => t.value === c.type)
      )
    );
  }

  onResourceDrop = (node: Slate.Node) => (drop: Rdf.Iri) => {
    const editor = this.editorRef.current;

    editor
      .moveToRangeOfNode(node)
      .setBlocks({
        type: Block.embed, data: { attributes: { src: drop.value } }
      });
    this.ensureDropTargetBlocksInEditor(editor);

    this.templateSelection = this.cancellation.deriveAndCancel(this.templateSelection);
    this.templateSelection.map(
      this.findTemplatesForResource(drop)
    ).observe({
      value: configs => {
        const availableTemplates = {
          ...this.state.availableTemplates,
          [drop.value]: configs,
        };
        const defaultTemplate = _.first(configs);
        this.setState(
          { availableTemplates },
          () => {
            if (!defaultTemplate) {
              this.ensureDropTargetBlocksInEditor(editor);
              return;
            }

            editor
              .moveToRangeOfNode(node)
              .setBlocks({
                type: Block.embed,
                data: {
                  attributes: {
                    src: drop.value, type: RESOURCE_MIME_TYPE, template: defaultTemplate.id
                  }
                }
              });
            this.ensureDropTargetBlocksInEditor(editor);
          }
        );
      }
    });
  }

  // - drag and drop

  emptyBlock = (props: RenderBlockProps) => {
    return (
      <div {...props.attributes}>
      {
        this.props.readonly ? props.children :
        <DropArea
          shouldReactToDrag={iri => iri.value !== this.props.documentIri}
          dropMessage='Drop here to add item to the narrative.'
          onDrop={this.onResourceDrop(props.node)}
        >
          {props.children}
        </DropArea>
      }
      </div>
    );
  }

  renderTextBlock = (tag: string, props: RenderBlockProps) => {
    const attributes = props.node.data.get('attributes', {});
    return React.createElement(tag, { ...props.attributes, ...attributes }, props.children);
  }

  renderBlock = (props: RenderBlockProps, editor: Editor, next: () => any) => {
    const { node: { type }, attributes, children } = props;
    switch (type) {
      case Block.empty: return this.emptyBlock(props);
      case Block.embed:
        return <ResourceBlock {...attributes} {...props}
          resourceTemplates={this.props.resourceTemplates} />;
      case Block.p:
      case Block.h1:
      case Block.h2:
      case Block.h3:
        return this.renderTextBlock(type, props);
      case Block.ol:
      case Block.ul:
      case Block.li:
        return React.createElement(type, attributes, children);
      default:
        return next();
    }
  }

  renderInline = (props: RenderInlineProps, editor: Editor, next: () => any) => {
    const { node: { type } } = props;
    switch (type) {
      case Inline.externalLink:
        return <ExternalLink {...props} editor={editor} />;
      case Inline.internalLink:
        return <InternalLink {...props} editor={editor} />;
      default:
        return next();
    }
  }

  renderMark = (props: RenderMarkProps, _editor: Editor, next: () => any): any => {
    const { children, mark: { type }, attributes } = props;

    switch (type) {
      case MARK.strong:
      case MARK.em:
      case MARK.u:
      case MARK.s:
        return React.createElement(type, attributes, children);
      default: return next();
    }
  }

  private onKeyDown = (event: React.KeyboardEvent, editor: Editor, next: () => void) => {
    const { value } = editor;
    if (isHotkey('enter', event.nativeEvent)) {
      if (
        value.selection.isCollapsed &&
        value.endBlock.type === Block.li &&
        value.endBlock.text === ''
      ) {
        // we are inside list and clicking enter on the empty li element
        editor
          .unwrapBlock(Block.ol)
          .unwrapBlock(Block.ul)
          .setBlocks(DEFAULT_BLOCK);
      } else if (
        value.selection.isCollapsed &&
        value.selection.start.isAtEndOfNode(value.endBlock) &&
        value.endBlock.type !== Block.li
      ) {
        editor.insertBlock(DEFAULT_BLOCK);
      } else {
        next();
      }
    } else if (isHotkey('tab', event.nativeEvent)) {
      event.preventDefault();
      if (value.selection.end.isInNode(value.document.nodes.last())) {
        editor
          .moveToEndOfBlock()
          .insertBlock(DEFAULT_BLOCK);
      } else {
        editor.moveToStartOfNextBlock();
      }
    } else {
      next();
    }
  }

  private onFocus = () => {
  }

  private onRefresh = () => {
    trigger({
      eventType: TextEditorEvents.NarrativeRefreshed,
      source: this.props.id
    })
  } 

  componentDidMount() {
    this.loadDocument();
  }

  private loadDocument() {
    if (this.props.documentIri) {
      const documentIri = Rdf.iri(this.props.documentIri);
      this.documentLoading.map(
        this.fetchDocument(documentIri)
      ).observe({
        value: this.onDocumentLoad,
        error: this.onDocumentLoadError,
      });
    }
  }

  componentDidUpdate(prevProps: TextEditorProps) {
    if (this.props.documentIri !== prevProps.documentIri) {
      this.documentLoading = this.cancellation.deriveAndCancel(this.documentLoading);
      this.setState(
        {
          documentIri: this.props.documentIri,
          loading: !!this.props.documentIri,
          loadError: undefined,
        },
        () => this.loadDocument()
      );
      return;
    }

    // when slate Value is rendered we need to find top most block for sidebar positioning

    const { value, anchorBlock } = this.state;
    let topAnchor = value.anchorBlock;
    if (value.anchorBlock?.type === Block.li) {
      topAnchor = value.document.getFurthestBlock(value.anchorBlock.key);
    }

    if (anchorBlock !== topAnchor) {
      this.setState({ anchorBlock: topAnchor });
    }
  }

  componentWillUnmount() {
    this.cancellation.cancelAll();
  }

  render() {
    if (this.state.loadError) {
      return (
        <ErrorNotification title='The narrative could not be loaded'
          errorMessage={this.state.loadError} />
      );
    } else if (this.state.loading) {
      return <Spinner spinnerDelay={0} />;
    } else {
      return (
        <div className={styles.narrativeHolder}>
          {this.props.readonly ? null :
          <Toolbar
                  saving={this.state.saving}
                  value={this.state.value}
                  anchorBlock={this.state.anchorBlock}
                  editor={this.editorRef}
                  options={this.state.availableTemplates}
                  onDocumentSave={this.onDocumentSave}
                  showDropdown={!!this.state.documentIri}
                  showRefresh={!!this.state.documentIri}
                  onRefresh={this.onRefresh}
          />
          }
            <div className={styles.sidebarAndEditorHolder}>
              <div className={styles.titleHolder}>
                {this.state.documentIri ? (
                <Draggable iri={this.state.documentIri}>
                  <span className={styles.draggableGripper} title='drag narrative'>
                    <Icon iconType='rounded' iconName='drag_indicator' symbol/>
                  </span>
                </Draggable>
              ) : null}
              <FormGroup bsClass={`${styles.titleInput}`}>
                <FormControl
                  value={this.state.title} type='text' readOnly={this.props.readonly}
                  onChange={event => this.setState({title: (event.target as any).value})}
                  placeholder='Please enter document title'
                />
              </FormGroup>
              </div>
              <div className={styles.editorContainer}>
                <Editor
                  ref={this.editorRef}
                  readOnly={this.props.readonly}
                  spellCheck={false}
                  value={this.state.value}
                  renderMark={this.renderMark}
                  renderBlock={this.renderBlock}
                  renderInline={this.renderInline}
                  onKeyDown={this.onKeyDown}
                  onDrop={() => {/**/ } }
                  onFocus={this.onFocus}
                  schema={schema}
                  onChange={this.onChange}
                  plugins={plugins}
                />
              </div>
            </div>
        </div>
      );
    }
  }

  private onDocumentLoad = (payload: [string, string]) => {
    const [fileName, content] = payload;
    let htmlTitle: string;
    const slateHtml =
      new Html({
        rules: SLATE_RULES,
        defaultBlock: Block.p as any,
        parseHtml: (html: string) => {
          const parsed = new DOMParser().parseFromString(html, 'text/html');
          const { title, body } = parsed;
          htmlTitle = title;
          return body;
        }
      });

    const value = this.ensureDropTargetBlocksInJson(
      slateHtml.deserialize(content, { toJSON: true })
    );
  
    // load templates for embeds
    const embeds =
      value.document.nodes
        .filter(
          n => n.object === 'block' && n.type === Block.embed
        ).reduce(
          (obj, n: Slate.BlockJSON) => {
            const iri = n.data.attributes.src;
            obj[iri] = this.findTemplatesForResource(Rdf.iri(iri));
            return obj;
          },
          {}
        ) as { string: Kefir.Property<any> };

    if (_.isEmpty(embeds)) {
      this.setState({
        value: Slate.Value.fromJS(value), fileName, loading: false, title: htmlTitle,
      });
    } else {
      this.documentLoading.map(
        Kefir.combine(embeds).take(1)
      ).observe({
        value: templates => this.setState({
          value: Slate.Value.fromJS(value), fileName, loading: false, title: htmlTitle,
          availableTemplates: templates
        }),
        error: this.onDocumentLoadError,
      });
    }
  }

  /** Shows the error instead of leaving the spinner up forever. */
  private onDocumentLoadError = (error: any) => {
    console.error(error);
    this.setState({ loading: false, loadError: error });
  }

  private getFileManager(): FileManager {
    const { repository } = this.context.semanticContext;
    return new FileManager({ repository });
  }

  private fetchDocument(documentIri: Rdf.Iri): Kefir.Property<[string, string]> {
    return this.getFileManager()
      .getFileResource(documentIri)
      .flatMap(resource => {
        const fileUrl = FileManager.getFileUrl(resource.fileName, this.props.storage);
        return requestAsProperty(
          http.get(fileUrl)
            .accept('text/html')
        ).map(
          response => ([resource.fileName, response.text] as [string, string])
        );
      })
      .toProperty();
  }

  private wrapInHtml(title: string, body: string) {
    return (
      `<html>
  <head>
    <meta charset="utf-8" />
    <title>${title}</title>
  </head>
  <body>${body}</body>
</html>`
    );
  }

  private addRefersToStatementsToConstructQuery = () => {
      const indexOfBracket = this.props.resourceQuery.indexOf('}');
      if (indexOfBracket === -1) {
        return this.props.resourceQuery; // Return the original text if no comma is found
      }
      let referredStatements = '';
      this.state.blockEmbedReferences.forEach(block => {
        referredStatements += "?__resourceIri__ crm:P67_refers_to <" + block.resourceIri.value + "> .";
      })
      // Split the text at the first comma, insert the string, and rejoin
      return this.props.resourceQuery.slice(0, indexOfBracket) + 
             referredStatements + 
             this.props.resourceQuery.slice(indexOfBracket);
    };

  private onDocumentSave = () => {
    this.setState({saving: true});
    const { value, title, documentIri} = this.state;
    const isEdit = !!documentIri

    const html = new Html({ rules: SLATE_RULES });
    const serializableValue = Slate.Value.fromJS(
      this.removeEmptyBlocksFromJson(value)
    );
    const content =
      this.wrapInHtml(title, html.serialize(serializableValue));

    this.state.blockEmbedReferences = [];
    // load templates for embeds
    const embeds =
      value.document.nodes
        .filter(
          n => n.object === 'block' && n.type === Block.embed
        ).forEach(block => {
            const blockNode = block as Slate.Block;
            this.state.blockEmbedReferences
                  .push({resourceIri:Rdf.iri(blockNode.data["_root"]["entries"]["0"]["1"]["src"]),
                         embedded:true});})  
 
    const blob = new Blob([content]);
    const fileName =
      this.state.fileName || title.replace(/[^a-z0-9_\-]/gi, '_') + '.html';
    const file = new File([blob], fileName);

    const parsedResouercQuery =
      SparqlUtil.parseQuery(
        this.addRefersToStatementsToConstructQuery()
      ); 
    let contextUri = "http://www.researchspace.org/instances/narratives";
    let filename = contextUri+"/"+file.name;
    let digitization_process = contextUri+"/"+file.name+"/digitization_process";
    let html_file = contextUri+"/"+file.name+"/file";
    const resourceQuery =
      SparqlUtil.serializeQuery(
        SparqlClient.setBindings(
          parsedResouercQuery, { '__label__': Rdf.literal(title),
                                 '__digitizationProcess__':Rdf.iri(digitization_process),
                                 '__file__':Rdf.iri(html_file) }
        )
      );
    
    this.cancellation.map(
      this.getFileManager().uploadFileAsResource({
        file,
        storage: this.props.storage,
        generateIriQuery: this.props.generateIriQuery,
        resourceQuery: resourceQuery,
        contextUri: contextUri,
        fileNameHack: true
      })
    ).observe({
      value: resource => {
        this.setState({documentIri: resource.value, saving: false});
        trigger({
          eventType: isEdit ? TextEditorEvents.NarrativeUpdated : TextEditorEvents.NarrativeCreated,
          source: this.props.id,
          data: {
            iri: this.state.documentIri
          }
        })
      },
      error: error => { console.error(error) },
    });
  }
}
/*
 ?__resourceIri__ crmdig:L60i_is_documented_in ?digitizationProcess .
        ?__resourceIri__/digitization_process> a crmdig:D2_Digitization_Process .
        ?__resourceIri__/digitization_process> crmdig:L11_had_output ?__file__ .
        ?__resourceIri__/file> a rs:EX_File .
        ?__resourceIri__/file> mp:fileName ?__fileName__.
        ?__resourceIri__/file> mp:mediaType "text/html".
   */
export default TextEditor;
