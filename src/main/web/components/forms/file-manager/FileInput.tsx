/**
 * ResearchSpace
 * Copyright (C) 2022-2024, © Kartography Community Interest Company
 * Copyright (C) 2020, © Trustees of the British Museum
 * Copyright (C) 2015-2019, metaphacts GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
import * as Kefir from 'kefir';
import { listen } from 'platform/api/events';
import { FormResourcePersisted } from '../FormEvents';
import * as React from 'react';
import * as _ from 'lodash';
import * as SparqlJs from 'sparqljs';
import { FormControl, Button, FormGroup, Radio, ProgressBar } from 'react-bootstrap';

import { Cancellation } from 'platform/api/async';
import { Rdf, vocabularies } from 'platform/api/rdf';
import { SparqlClient, SparqlUtil } from 'platform/api/sparql';
import { FileManager } from 'platform/api/services/file-manager';

import { Alert, AlertConfig, AlertType } from 'platform/components/ui/alert';
import { Dropzone } from 'platform/components/ui/dropzone';
import { parseManifest, ManifestParseResult } from 'platform/data/iiif/manifest';
import { summarizeManifest, ManifestSummary } from 'platform/data/iiif/ManifestSummary';
import {
  fetchExternalText, normalizeProxyMap, clearManifestCache, ExternalFetchError, ProxyMap,
} from 'platform/data/iiif/ImageSource';

import {
  AtomicValueInputProps,
  AtomicValueInput,
  AtomicValueHandler,
  SingleValueInput,
  SingleValueHandlerProps,
} from '../inputs/SingleValueInput';
import { EmptyValue, CompositeValue, AtomicValue, FieldValue, ErrorKind } from '../FieldValues';
import FileVisualizer from './FileVisualizer';

import * as styles from './FileManager.scss';
import Icon from 'platform/components/ui/icon/Icon';

interface FileInputConfig {
  /** Target storage ID. */
  storage: string;

  /** Temporary storage ID. */
  tempStorage: string;

  /**
   * Media type pattern to allow only specific types of files.
   * See 
   * <a href='https://github.com/okonet/attr-accept' class='text-link-action' target='_blank' draggable='false'>https://github.com/okonet/attr-accept</a>
   *  for more information.
   */
  acceptPattern?: string;

  /**
   * SPARQL select query which is used to generate unique IRI for the uploaded file.
   * The query should have only one projection variable `?resourceIri` with the IRI.
   *
   * Also the query can use some variables which will be bound with values at runtime:
   * * `?__mediaType__`: media type: `image/png`, etc
   * * `?__fileName__`: file name, including extension
   */
  generateIriQuery?: string;

  /**
   * SPARQL construct query which is used to generate extra data that should be associated with
   * uploaded file.
   *
   * Also the query can use some variables which will be bound with values at runtime:
   * * `?__resourceIri__`: IRI generated with `generate-id-query`
   * * `?__mediaType__`: media type: `image/png`, etc
   * * `?__fileName__`: file name, including extension
   * * `?__subject__`: the subject of the form the input is in (e.g. the Image)
   * * `?__sourceUrl__`: the URL a manifest was fetched from with the Manifest URL option
   *   (unbound for other uploads), so the query can record where the file came from
   *
   * For an uploaded IIIF manifest (fetched or dropped, with `from-manifest-url`), its basic
   * parts, so the query can map them to the data model; each is unbound when the manifest lacks it:
   * * `?__manifestLabel__`, `?__manifestSummary__`: text
   * * `?__rights__`: licence or rights statement IRI
   * * `?__creditLine__`, `?__creditLabel__`: value and label of the required statement (attribution)
   * * `?__canvasCount__`: number of canvases
   * * One row per canvas, in the order the manifest lists them, added only when the query uses
   *   `?__canvasPosition__`:
   *   * `?__canvasPosition__` (xsd:integer, from 1): the place of the canvas in that list, its order
   *   * `?__canvasId__` (literal): the canvas id, unbound when it is missing or not unique
   *   * `?__canvasRef__` (literal): names the canvas in an image id, `?__fileName__` + `#` + ref; the
   *     percent-encoded canvas id, or the position when there is no usable canvas id
   *   * `?__canvasLabel__` (literal, unbound when the canvas has none): a name to show only
   *   * `?__canvasHasImage__` (xsd:boolean): whether the canvas has an image that can be shown
   *   * `?__canvasNonPaged__` (xsd:boolean): whether the manifest marks the canvas `non-paged`
   *   * `?__canvasWidth__`, `?__canvasHeight__` (xsd:integer, unbound when not known)
   */
  resourceQuery?: string;

  /**
   * Required to be specified if file name predicate in the `resource-query`
   * is different from the default.
   */
  namePredicateIri?: string;

  /**
   * Required to be specified if media type predicate in the `resource-query`
   * is different from the default.
   */
  mediaTypePredicateIri?: string;

  /**
   * Placeholder for the drop zone. It's also possible to provide
   * custom placeholder by passing a child component.
   */
  placeholder?: string;


  /**
   * Upload file from the url or drop.
   * @default false
   */
  fromUrlOrDrop?: boolean;

  /**
   * Adds a "Manifest URL" option (with `from-url-or-drop`) for fetching a IIIF Presentation 2 or 3
   * manifest. The manifest is checked before upload; HTML pages, error responses and other JSON
   * are refused. Dropped JSON files are checked the same way.
   * @default false
   */
  fromManifestUrl?: boolean;

  /**
   * Fetches manifests from matching servers through ResearchSpace's reverse proxy
   * (config/proxy.prop): external URL prefix -> local proxy prefix, e.g.
   * `{"https://framemark.vam.ac.uk/": "/proxy/vam/"}`. Other manifests are fetched directly.
   */
  proxyMap?: ProxyMap | string;
}

export interface FileInputProps extends AtomicValueInputProps, FileInputConfig {}

type SelectMode = 'url' | 'manifest url' | 'file';

interface State {
  alertState?: AlertConfig;
  progress?: number;
  progressText?: string;
  selectUrl?: SelectMode;
  /** A manifest URL is being fetched: Fetch is disabled until it is done. */
  fetchingManifest?: boolean;
}

/**
 * File uploader which works in a couple with field and is used as
 * an input components on forms page.
 * (See documentation page for semantic forms.)
 */
export class FileInput extends AtomicValueInput<FileInputProps, State> {
  private readonly cancellation = new Cancellation();
  private urlInputRef: HTMLInputElement;
  private manifestUrlInputRef: HTMLInputElement;

  constructor(props: FileInputProps, context: any) {
    super(props, context);
    this.state = {
      alertState: undefined,
      progress: undefined,
      progressText: undefined,
      selectUrl: 'file',
    };
    this.getHandler()._setFileManager(this.getFileManager());
  }

  private getHandler(): FileHandler {
    const { handler } = this.props;
    if (!(handler instanceof FileHandler)) {
      throw new Error('Invalid value handler for CompositeInput');
    }
    return handler;
  }

  private getFileManager() {
    const { repository } = this.context.semanticContext;
    return new FileManager({ repository });
  }

  onDropAccepted(files: File[], origin: UploadOrigin = {}) {
    this.setState({ alertState: null, progress: null });
    const file = files[0];

    // upload file to the temporal storage
    this.cancellation
      .map(
        this.getFileManager().uploadFileTemporary({
          storage: this.props.tempStorage,
          file: file,
          onProgress: (percent) =>
            this.setState({
              progress: percent,
              progressText: 'Uploading ...',
            }),
        })
      )
      .observe({
        value: (temporaryResourceIri) => {
          const notice = origin.manifest ? describeCanvasIdFallback(origin.manifest) : undefined;
          this.setState({
            alertState: notice ? { alert: AlertType.INFO, message: notice } : null,
            progress: null,
          });
          if (origin.sourceUrl || origin.manifest) {
            this.getHandler().rememberOrigin(temporaryResourceIri, origin);
          }
          this.getHandler().rememberReplaced(temporaryResourceIri, this.props.value);
          const newValue = AtomicValue.set(this.props.value, { value: temporaryResourceIri });
          this.props.updateValue(() => newValue);
        },
        error: (error) => {
          this.setState({
            alertState: {
              alert: AlertType.WARNING,
              message: `Failed to upload file "${file.name}": ${error} - ${error.response.text}`,
            },
            progress: null,
          });
        },
      });
  }

  onDropRejected(files: File[]) {
    const file = files[0];
    this.setState({
      alertState: {
        alert: AlertType.WARNING,
        message: `Incompatible file type: expected ${this.props.acceptPattern}, got ${file.type}`,
      },
      progress: null,
    });
  }

  render() {
    const resourceIri = FieldValue.asRdfNode(this.props.value) as Rdf.Iri | undefined;
    const temporaryIri = resourceIri && FileManager.isTemporaryResource(resourceIri);

    return (
      <div className={styles.FileManagerContainer}>
        <div className={styles.header}>
          {this.state.progress ? (
            <ProgressBar
              style={{ marginBottom: '10px' }}
              active={true}
              min={0}
              max={100}
              now={this.state.progress}
              label={this.state.progressText}
            ></ProgressBar>
          ) /*: resourceIri && !temporaryIri ? (
            <div className={`${styles.uploadedImageIri}`} 
             title={resourceIri.value} href={resourceIri.value} 
            >
              <div>Filename: </div>
              <div>{resourceIri.value}</div>
            </div>
          ) : resourceIri ? (
            <div className={`${styles.uploadedImageIri} alert-component alert-component__success`} title="File loaded">
              <Icon iconType='rounded' iconName='done' symbol className='icon-left'/>
              File <span>{resourceIri.value}</span> loaded.
            </div>
          ) */ : null}
        </div>
        
        <div className={resourceIri ? styles.FileManagerUploaded : styles.FileManager}>
          {resourceIri ? (
            <div className={styles.fileContainer}>
              <FileVisualizer
                iri={resourceIri.value}
                storage={temporaryIri ? this.props.tempStorage : this.props.storage}
                namePredicateIri={this.props.namePredicateIri}
                mediaTypePredicateIri={this.props.mediaTypePredicateIri}
              ></FileVisualizer>
              <button className={`btn btn-default btn-textAndIcon`} style={{ minHeight: '38px' }}>
                  <Icon iconType='rounded' iconName='delete' symbol={true} onClick={this.removeFile} />
                </button>
            </div>
          ) : (
            this.renderBody()
          )}
        </div>
        
      </div>
    );
  }

  renderBody = () => {
    if (FieldValue.isEmpty(this.props.value)) {
      if (this.props.fromUrlOrDrop) {
        return (
          <div className={styles.selectorHolder}>
            {this.renderInputSelector()}
            {this.state.selectUrl === 'url'
              ? this.renderUrlInput()
              : this.state.selectUrl === 'manifest url' && this.props.fromManifestUrl
                ? this.renderManifestUrlInput()
                : this.renderDropZone()}
          </div>
        );
      } else {
        return this.renderDropZone();
      }
    } else if (this.state.alertState) {
      return this.renderError();
    } else {
      return this.renderProgress();
    }
  };

  renderProgress() {
    return <div className={styles.emptyBody}>Loading..</div>;
  }

  renderError() {
    return <div className={styles.emptyBody}>Error</div>;
  }

  renderDropZone() {
    const alert = this.state.alertState ? <Alert {...this.state.alertState}></Alert> : null;
    const placeholder = this.props.placeholder || 'Drag file or click to upload';
    return (
      <div className={styles.FileUploader}>
        <Dropzone
          accept={this.props.acceptPattern}
          onDropAccepted={this.onDropFiles}
          onDropRejected={this.onDropRejected.bind(this)}
          noClick={Boolean(this.state.progress)}
        >
          {(this.props.children as JSX.Element | JSX.Element[]) || (
            <div className='placeholder-item'>
              <Icon iconType='rounded' iconName='upload' symbol className='upload_icon'/>
              <div>{placeholder}</div>
            </div>
          )}
        </Dropzone>
        {alert ? <div className={styles.alertComponent}>{alert}</div> : null}
      </div>
    );
  }


  renderUrlInput = () => {
    const alert = this.state.alertState ? <Alert {...this.state.alertState}></Alert> : null;
    return (
      <React.Fragment>
        {alert ? <div className={styles.alertComponent}>{alert}</div> : null}

        <div className={styles.urlInputHolder}>
          <FormControl inputRef={ref => { this.urlInputRef = ref; }}
            type='text' placeholder='Enter file URL' />
          <Button bsStyle='default' 
                  className='btn-action'
                  type='submit'
                  onClick={this.fetchFileFromUrl}
          >Fetch</Button>
        </div>
      </React.Fragment>
    );
  }

  renderManifestUrlInput = () => {
    const alert = this.state.alertState ? <Alert {...this.state.alertState}></Alert> : null;
    return (
      <React.Fragment>
        {alert ? <div className={styles.alertComponent}>{alert}</div> : null}

        <div className={styles.urlInputHolder}>
          <FormControl inputRef={ref => { this.manifestUrlInputRef = ref; }}
            type='text' placeholder='Enter IIIF manifest URL' />
          <Button bsStyle='default'
                  className='btn-action'
                  type='submit'
                  disabled={Boolean(this.state.fetchingManifest)}
                  onClick={this.fetchManifestFileFromUrl}
          >Fetch</Button>
        </div>
      </React.Fragment>
    );
  }

  renderInputSelector = () => {
    return (
      <div className={styles.selectorContainer}>
        <Radio inline
          checked={this.state.selectUrl === 'file'}
          onClick={ () => this.setState({selectUrl: 'file', alertState: null}) }
        >
          File upload
        </Radio>{' '}
        <Radio inline
          checked={this.state.selectUrl === 'url'}
          onClick={ () => this.setState({selectUrl: 'url', alertState: null}) }
        >
          URL
        </Radio>{' '}
        {this.props.fromManifestUrl ? (
          <Radio inline
            checked={this.state.selectUrl === 'manifest url'}
            onClick={ () => this.setState({selectUrl: 'manifest url', alertState: null}) }
          >
            Manifest URL
          </Radio>
        ) : null}
      </div>
    );
  }

  /**
    * Checks if the given file name ends with a file extension.
    * Returns true if a dot is followed by one or more alphanumeric characters at the end.
    */
  endsWithFileExtension(fileName: string): boolean {
    return /\.[a-zA-Z0-9]+$/.test(fileName);
  }

  /**
  * Given a file name and a blob MIME type, this function returns a new file name.
  * If the file name already has an extension, it is returned unchanged.
  * Otherwise, an extension (determined from the blob type) is appended.
  *
  * @param fileName - The original file name, possibly without an extension.
  * @param mediaType - The MIME type (e.g., "image/jpeg", "application/pdf").
  * @returns The file name with an extension appended if it was missing.
  */
  addExtensionIfMissing(fileName: string, mediaType: string): string {
    // If the file name already ends with an extension, return it unchanged.
    if (this.endsWithFileExtension(fileName)) {
      return fileName;
    }

    // Define a mapping from MIME types to preferred file extensions.
    const mapping: { [key: string]: string } = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/gif": "gif",
      "text/plain": "txt",
      "application/ld+json": "json",
      "application/json": "json",
      "application/pdf": "pdf",
      // Add additional mappings as needed.
    };
    // Ignore parameters such as charset or profile: application/ld+json;profile="..."
    const baseType = (mediaType || '').split(';')[0].trim().toLowerCase();
    // Try to get the extension from our mapping.
    let ext = mapping[baseType];

    // If no mapping exists but the MIME type has a slash, use the part after the slash.
    if (!ext && baseType.includes('/')) {
      ext = baseType.split('/')[1].replace(/^.*\+/, '');
    }

    // Append the extension if determined; otherwise, return the original file name.
    return ext ? `${fileName}.${ext}` : fileName;
  }            

  fetchFileFromUrl = () => {
    /** 
     * Using AllOrigins Raw Endpoint:
     *  This solution uses AllOrigins’ raw endpoint (/raw) which is designed to return the fetched content directly. 
     *  By appending the encoded target URL to the proxy URL, the request is routed through AllOrigins
     */
    const proxyUrl = 'https://api.allorigins.win/raw?url=';

    if (!_.isEmpty(this.urlInputRef?.value)) {
      fetch(proxyUrl + encodeURIComponent(this.urlInputRef.value))
        .then((response) => {
          if (!response.ok) {
            this.setState({
              alertState: {
                alert: AlertType.WARNING,
                message: 'Failed to fetch file from URL!',
              }
            });
          }
          return response.blob();
        })
        .then(
          blob => { 
            const tmpFileName = this.endsWithFileExtension(this.urlInputRef.value)?
                                this.urlInputRef.value:this.addExtensionIfMissing(this.urlInputRef.value,blob.type);
 
            this.onDropAccepted([new File([blob], tmpFileName, {type: blob.type})]);
          }
        ).catch((e: Error) => {
          this.setState({
            alertState: {
              alert: AlertType.WARNING,
              message: e.message + ' Try to upload the file manually.',
            }
          });
        });

    }
  }

  fetchManifestFileFromUrl = () => {
    const url = (this.manifestUrlInputRef?.value || '').trim();
    if (!url || this.state.fetchingManifest) {
      return;
    }
    this.setState({ alertState: null, fetchingManifest: true });
    this.fetchManifestText(url)
      .then((text) => {
        this.setState({ fetchingManifest: false });
        const result = parseManifest(text, { sourceUrl: url });
        const problem = describeManifestProblem(result);
        if (problem) {
          throw new Error(problem);
        }
        this.onDropAccepted([new File([text], manifestFileName(url), { type: MANIFEST_MEDIA_TYPE })], {
          sourceUrl: url,
          manifest: summarizeManifest(result.manifest),
        });
      })
      .catch((e: Error) => {
        this.setState({ fetchingManifest: false });
        this.showWarning(e.message);
      });
  }

  /**
   * Fetches the manifest: through the reverse proxy when its URL matches the proxy map, upgraded
   * to https on an https page otherwise (see fetchExternalText).
   */
  private fetchManifestText(url: string): Promise<string> {
    return fetchExternalText(url, { proxyMap: normalizeProxyMap(this.props.proxyMap) }).catch((error: any) => {
      const reason = error && error.message ? error.message : String(error);
      const direct = error instanceof ExternalFetchError && error.kind === 'network';
      throw new Error(
        `Could not fetch ${url}: ${reason}.` +
          (direct ? ' You can also download the manifest and upload it as a file.' : '')
      );
    });
  }

  /** Dropped files: JSON is checked as a manifest when manifests are enabled; other files upload as before. */
  onDropFiles = (files: File[]) => {
    const file = files[0];
    const isJson = file && (/json/i.test(file.type) || /\.json$/i.test(file.name));
    if (!this.props.fromManifestUrl || !isJson) {
      this.onDropAccepted(files);
      return;
    }
    file.text().then((text) => {
      const result = parseManifest(text);
      const problem = describeManifestProblem(result);
      if (problem) {
        this.showWarning(`${file.name}: ${problem}`);
      } else {
        this.onDropAccepted(files, { manifest: summarizeManifest(result.manifest) });
      }
    }, (e: Error) => this.showWarning(`${file.name}: ${e.message}`));
  }

  private showWarning(message: string) {
    this.setState({ alertState: { alert: AlertType.WARNING, message }, progress: null });
  }

  removeFile = () => {
    const iri = FieldValue.asRdfNode(this.props.value) as Rdf.Iri;
    if (FileManager.isTemporaryResource(iri)) {
      this.getFileManager()
        .deleteFileResource(iri, this.props.storage)
        .observe({
          value: () => this.props.updateValue(() => FieldValue.empty),
          error: (error) => {
            this.setState({
              alertState: {
                alert: AlertType.WARNING,
                message: `Failed to delete file: ${error}`,
              },
              progress: null,
            });
          },
        });
    } else {
      // A saved file taken out: a manifest uploaded in its place replaces it on save (see finalize).
      this.getHandler().rememberRemoved(iri);
      this.props.updateValue(() => FieldValue.empty);
    }
  };

  componentWillUnmount() {
    this.cancellation.cancelAll();
    if (this.props && this.props.value.type !== 'empty') {
      const iri = FieldValue.asRdfNode(this.props.value) as Rdf.Iri;
      if (FileManager.isTemporaryResource(iri)) {
        this.getFileManager().removeTemporaryResource(iri, this.props.storage);
      }
    }
  }

  static makeHandler(props: SingleValueHandlerProps<FileInputProps>) {
    return new FileHandler(props);
  }
}

class FileHandler extends AtomicValueHandler {
  private readonly baseInputProps: FileInputProps;
  private fileManager: FileManager | undefined;

  constructor(props: SingleValueHandlerProps<FileInputProps>) {
    super(props);
    this.baseInputProps = props.baseInputProps;
  }

  // HACK: we need to access FileManager but it depends on outer semantic context
  // which is unfortune. In the future is would be better to provide repository
  // explicitly in props to avoid this.
  _setFileManager(fileManager: FileManager) {
    this.fileManager = fileManager;
  }

  /** Source URLs of fetched manifests, by temporary file IRI, until the form is saved. */
  private readonly origins = new Map<string, UploadOrigin>();

  /** The saved file each upload replaces, by temporary file IRI, until the form is saved. */
  private readonly replaced = new Map<string, Rdf.Iri>();

  /** The saved file last taken out of the field (an upload after it replaces it). */
  private removed: Rdf.Iri | undefined;

  rememberRemoved(fileIri: Rdf.Iri) {
    this.removed = fileIri;
  }

  /** Records which saved file (the field's value, or the one taken out before) an upload replaces. */
  rememberReplaced(temporaryIri: Rdf.Iri, previous: FieldValue) {
    const node = FieldValue.isAtomic(previous) ? previous.value : undefined;
    const saved =
      node && node.isIri() && !FileManager.isTemporaryResource(node as Rdf.Iri) ? (node as Rdf.Iri) : this.removed;
    if (saved) {
      this.replaced.set(temporaryIri.value, saved);
    }
  }

  /**
   * Deletes a replaced manifest file once the form has saved subject (Form.ResourcePersisted): the
   * form removes the link to the old file with a pattern that reads the old file's graph, so the
   * graph must still be there then. If the form is not saved within a few minutes (or saves in a way
   * that does not fire the event), the old file is kept.
   */
  private deleteWhenSaved(subject: Rdf.Iri, previous: Rdf.Iri, created: Rdf.Iri, newMediaType: string) {
    listen({ eventType: FormResourcePersisted })
      .filter((event) => event.data && event.data.iri === subject.value)
      .take(1)
      .takeUntilBy(Kefir.later(REPLACED_FILE_WAIT_MS, true))
      .flatMap(() => this.deleteReplacedManifest(previous, created, newMediaType))
      .observe({});
  }

  /**
   * After a manifest replaced a saved manifest file: deletes the old file and its resource, whose
   * graph describes the old manifest's items, rights and credit line for the same subject (so they
   * would otherwise add up with the new ones). Other files are left as they are. Never fails.
   */
  private deleteReplacedManifest(previous: Rdf.Iri, created: Rdf.Iri, newMediaType: string): Kefir.Property<void> {
    const isManifest = (mediaType: string, fileName?: string) =>
      /json/i.test(mediaType || '') || /\.json$/i.test(fileName || '');
    if (!this.fileManager || previous.value === created.value || !isManifest(newMediaType)) {
      return Kefir.constant(undefined);
    }
    const predicates = {
      namePredicateIri: this.baseInputProps.namePredicateIri,
      mediaTypePredicateIri: this.baseInputProps.mediaTypePredicateIri,
    };
    return this.fileManager
      .getFileResource(previous, predicates)
      .flatMap((old) =>
        isManifest(old.mediaType, old.fileName)
          ? this.fileManager.deleteFileResource(previous, this.baseInputProps.storage, predicates).map(() => {
              clearManifestCache();
            })
          : Kefir.constant(undefined)
      )
      .map((): void => undefined)
      .flatMapErrors((error) => {
        console.warn(`The replaced manifest file ${previous.value} could not be deleted:`, error);
        return Kefir.constant<void>(undefined);
      })
      .toProperty();
  }

  rememberOrigin(temporaryIri: Rdf.Iri, origin: UploadOrigin) {
    this.origins.set(temporaryIri.value, origin);
  }

  /** The resource query with the upload variables bound (see bindUploadContext). */
  resourceQueryFor(temporaryIri: Rdf.Iri, subject?: Rdf.Iri): string | undefined {
    const query = this.baseInputProps.resourceQuery;
    const origin = this.origins.get(temporaryIri.value) || {};
    return query ? bindUploadContext(query, { ...origin, subject }) : query;
  }


  finalize(value: EmptyValue | AtomicValue, owner: EmptyValue | CompositeValue): Kefir.Property<FieldValue> {
    if (value.type === EmptyValue.type) {
      return Kefir.constant(value);
    }
    const resourceIri = value.value as Rdf.Iri;
    if (!FileManager.isTemporaryResource(resourceIri)) {
      return Kefir.constant(value);
    } else if (this.fileManager) {
      return this.fileManager
        .getFileResource(resourceIri)
        .flatMap((resource) => {
            return this.fileManager
            .createResourceFromTemporaryFile({
              fileName: resource.fileName,
              storage: this.baseInputProps.storage,
              temporaryStorage: this.baseInputProps.tempStorage,
              generateIriQuery: this.baseInputProps.generateIriQuery,
              resourceQuery: this.resourceQueryFor(
                resourceIri,
                FieldValue.isComposite(owner) ? owner.subject : undefined
              ),
              mediaType: resource.mediaType,
            })
            .flatMap((createdResourceIri) => {
              const previous = this.replaced.get(resourceIri.value);
              this.origins.delete(resourceIri.value);
              this.replaced.delete(resourceIri.value);
              this.removed = undefined;
              if (previous && FieldValue.isComposite(owner)) {
                this.deleteWhenSaved(owner.subject, previous, createdResourceIri, resource.mediaType);
              }
              return Kefir.constant(AtomicValue.set(value, { value: createdResourceIri }));
            });
        })
        .toProperty();
    } else {
      return Kefir.constant(
        FieldValue.replaceError(value, {
          kind: ErrorKind.Validation,
          message: 'Cannot finalize FileInput value without a FileManager instance',
        })
      );
    }
  }
}

SingleValueInput.assertStatic(FileInput);

const MANIFEST_MEDIA_TYPE = 'application/ld+json';

/** How long a replaced manifest file waits for its form to be saved before it is kept. */
const REPLACED_FILE_WAIT_MS = 5 * 60 * 1000;

/** Where an uploaded file came from: the URL it was fetched from and, for a manifest, its summary. */
export interface UploadOrigin {
  sourceUrl?: string;
  manifest?: ManifestSummary;
}

export interface UploadContext extends UploadOrigin {
  /** The subject of the form the file input is in. */
  subject?: Rdf.Iri;
}

/**
 * Variables of the resource query bound in the browser, in addition to the ones the server binds
 * (__resourceIri__, __fileName__, __mediaType__, __contextUri__). A variable whose value is not
 * known stays unbound, so patterns using it produce no triples. A known value replaces the
 * variable in the query text, so test with isIRI() or isLiteral(), not BOUND().
 */
export const UPLOAD_VARIABLES = {
  /** IRI: the subject of the form, e.g. the Image the file belongs to. */
  subject: '__subject__',
  /** IRI: the URL a manifest was fetched from. */
  sourceUrl: '__sourceUrl__',
  /** Literals and IRI from an uploaded manifest. */
  manifestLabel: '__manifestLabel__',
  manifestSummary: '__manifestSummary__',
  rights: '__rights__',
  creditLine: '__creditLine__',
  creditLabel: '__creditLabel__',
  /** xsd:integer: number of canvases in the manifest. */
  canvasCount: '__canvasCount__',
  /** One VALUES row per canvas, added only when the query uses ?__canvasPosition__; see resourceQuery. */
  canvasPosition: '__canvasPosition__',
  canvasId: '__canvasId__',
  canvasRef: '__canvasRef__',
  canvasLabel: '__canvasLabel__',
  canvasHasImage: '__canvasHasImage__',
  canvasNonPaged: '__canvasNonPaged__',
  canvasWidth: '__canvasWidth__',
  canvasHeight: '__canvasHeight__',
};

/**
 * Binds the upload variables (UPLOAD_VARIABLES) in a file resource query. Queries that use none of
 * them, or cannot be parsed here, are returned unchanged.
 */
export function bindUploadContext(query: string, context: UploadContext): string {
  const V = UPLOAD_VARIABLES;
  const bindings: { [variable: string]: Rdf.Node } = {};
  const setIri = (variable: string, value: string | undefined) => {
    const iri = value && sparqlSafeIri(value);
    if (iri) {
      bindings[variable] = Rdf.iri(iri);
    }
  };
  const setText = (variable: string, value: string | undefined) => {
    if (value) {
      bindings[variable] = Rdf.literal(value);
    }
  };
  if (context.subject && context.subject.value) {
    bindings[V.subject] = context.subject;
  }
  setIri(V.sourceUrl, context.sourceUrl);
  const manifest = context.manifest;
  if (manifest) {
    setText(V.manifestLabel, manifest.label);
    setText(V.manifestSummary, manifest.summary);
    setIri(V.rights, manifest.rights);
    setText(V.creditLine, manifest.creditLine);
    setText(V.creditLabel, manifest.creditLabel);
    bindings[V.canvasCount] = Rdf.literal(String(manifest.canvases.length), vocabularies.xsd.integer);
  }
  const used = Object.keys(bindings).filter((variable) => usesVariable(query, variable));
  const integer = (value: number) => Rdf.literal(String(value), vocabularies.xsd.integer);
  const boolean = (value: boolean) => Rdf.literal(value ? 'true' : 'false', vocabularies.xsd.boolean);
  const pages =
    manifest && usesVariable(query, V.canvasPosition)
      ? manifest.canvases.map((canvas) => {
          const row: { [variable: string]: Rdf.Node } = {
            [V.canvasPosition]: integer(canvas.page),
            [V.canvasRef]: Rdf.literal(canvas.ref),
            [V.canvasHasImage]: boolean(canvas.hasImage),
            [V.canvasNonPaged]: boolean(!!canvas.nonPaged),
          };
          if (canvas.id) {
            row[V.canvasId] = Rdf.literal(canvas.id);
          }
          if (canvas.label) {
            row[V.canvasLabel] = Rdf.literal(canvas.label);
          }
          if (canvas.width && canvas.height) {
            row[V.canvasWidth] = integer(canvas.width);
            row[V.canvasHeight] = integer(canvas.height);
          }
          return row;
        })
      : [];
  if (used.length === 0 && pages.length === 0) {
    return query;
  }
  try {
    let parsed = SparqlUtil.parseQuery(query);
    if (used.length > 0) {
      parsed = SparqlClient.setBindings(parsed, _.pick(bindings, used));
    }
    if (pages.length > 0) {
      parsed = SparqlClient.prepareParsedQuery(pages)(parsed as SparqlJs.Query);
    }
    return SparqlUtil.serializeQuery(parsed);
  } catch (e) {
    console.warn('Could not bind the upload variables in the file resource query', e);
    return query;
  }
}

/** Binds only ?__sourceUrl__; see bindUploadContext. */
export function bindSourceUrl(query: string, sourceUrl: string): string {
  return bindUploadContext(query, { sourceUrl });
}

function usesVariable(query: string, variable: string): boolean {
  return new RegExp(`[?$]${variable}\\b`).test(query);
}

/** The URL normalised, with the characters URL leaves alone but SPARQL IRIs forbid escaped. */
function sparqlSafeIri(url: string): string | undefined {
  try {
    return new URL(url).href.replace(/[|^`{}\\<>"]/g, (c) => encodeURIComponent(c));
  } catch (e) {
    return undefined;
  }
}

/**
 * A notice when some canvases of a manifest with several canvases have no unique id: their items
 * are then named by their position, which does not survive a change to the manifest's canvases.
 */
export function describeCanvasIdFallback(manifest: ManifestSummary): string | undefined {
  if (manifest.canvases.length < 2) {
    return undefined;
  }
  const unnamed = manifest.canvases.filter((canvas) => canvas.id === undefined).length;
  if (unnamed === 0) {
    return undefined;
  }
  return `${unnamed} of the ${manifest.canvases.length} canvases in this manifest have no unique id, ` +
    `so their items are named by their position in the manifest. ` +
    `If the source later adds, removes or reorders canvases, these items cannot be matched again.`;
}

/** Why a parse result cannot be uploaded as a manifest, or undefined if it can. */
function describeManifestProblem(result: ManifestParseResult): string | undefined {
  if (result.status === 'not-manifest') {
    return `This is a IIIF ${result.resourceType || 'resource'}, not a manifest.`;
  }
  if (result.status !== 'rejected') {
    return undefined;
  }
  const first = result.diagnostics.find((d) => d.severity === 'error');
  if (first && (first.code === 'INVALID_JSON' || first.code === 'INVALID_ROOT')) {
    return 'The URL did not return a JSON manifest (it may be an error or login page).';
  }
  return `This is not a usable IIIF manifest${first ? ` (${first.code}${first.path ? ' at ' + first.path : ''})` : ''}.`;
}

/** A file name for a fetched manifest: the last path segment, made safe, ending in .json. */
function manifestFileName(url: string): string {
  let segment = '';
  try {
    const parts = new URL(url).pathname.split('/').filter((p) => p.length > 0);
    segment = decodeURIComponent(parts[parts.length - 1] || '');
  } catch (e) {
    segment = '';
  }
  const base = segment.replace(/\.json$/i, '').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '') || 'manifest';
  return `${base}.json`;
}

export default FileInput;
