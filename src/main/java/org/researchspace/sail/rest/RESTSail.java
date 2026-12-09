/**
 * ResearchSpace
 * Copyright (C) 2021, © Trustees of the British Museum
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

package org.researchspace.sail.rest;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import javax.ws.rs.client.Client;
import javax.ws.rs.client.ClientBuilder;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.eclipse.rdf4j.sail.SailException;
import org.glassfish.jersey.client.authentication.HttpAuthenticationFeature;
import org.researchspace.config.Configuration;
import org.researchspace.rest.filters.RequestRateLimitFilter;
import org.researchspace.rest.filters.UserAgentFilter;
import org.researchspace.secrets.SecretsHelper;

import com.google.inject.Inject;

/**
 * 
 * @author Janmaruko Hōrensō <@gspinaci>
 *
 */
public class RESTSail extends AbstractServiceWrappingSail<RESTSailConfig> {

  private static final Logger logger = LogManager.getLogger(RESTSail.class);

  /**
   * According to the documentation of JAX-RS, "initialization as well as disposal
   * of client may be a rather expensive operation", so we want to make sure that
   * we reuse the same client instance for all calls for the specific service.
   *
   * In Jersey Client is threadsafe, so it is fine to have the single instance in
   * the sail and access it from multiple sail connections.
   */
  private Client client;

  /**
   * Platform configuration, member-injected by the RepositoryManager when the
   * sail is created through a repository stack. Optional so the sail also
   * works standalone (e.g. in unit tests).
   */
  @Inject(optional = true)
  protected Configuration systemConfig;

  public RESTSail(RESTSailConfig config) {
    super(config);
  }

  /** Default connect timeout in milliseconds, see {@link #applyTimeouts}. */
  static final int DEFAULT_CONNECT_TIMEOUT = 5_000;

  /** Default read timeout in milliseconds, see {@link #applyTimeouts}. */
  static final int DEFAULT_READ_TIMEOUT = 30_000;

  /**
   * Set the connect and read timeouts of the HTTP client: {@code ephedra:connectTimeout}
   * and {@code ephedra:readTimeout} in milliseconds when configured, otherwise
   * {@link #DEFAULT_CONNECT_TIMEOUT} and {@link #DEFAULT_READ_TIMEOUT}. 0 waits
   * indefinitely. A timeout fails the query with an error instead of holding it.
   * The wait for {@code ephedra:requestRateLimit}, before the request is sent, is
   * not limited by these timeouts.
   */
  static ClientBuilder applyTimeouts(ClientBuilder clientBuilder, RESTSailConfig config) {
    int connectTimeout = config.getConnectTimeout() != null ? config.getConnectTimeout() : DEFAULT_CONNECT_TIMEOUT;
    int readTimeout = config.getReadTimeout() != null ? config.getReadTimeout() : DEFAULT_READ_TIMEOUT;
    return clientBuilder.connectTimeout(connectTimeout, TimeUnit.MILLISECONDS).readTimeout(readTimeout,
        TimeUnit.MILLISECONDS);
  }

  /**
   * Select the User-Agent for outgoing REST requests: the per-repository
   * {@code ephedra:userAgent} override wins; otherwise the platform-wide
   * {@code httpUserAgent} (environment.prop) applies — it is documented to
   * cover REST services as well as SPARQL endpoints (Wikimedia/Nominatim
   * User-Agent policies); the built-in default is the last resort.
   */
  static UserAgentFilter createUserAgentFilter(RESTSailConfig config, Configuration systemConfig) {
    if (config.getUserAgent() != null) {
      return new UserAgentFilter(config.getUserAgent());
    }
    if (systemConfig != null) {
      return new UserAgentFilter(systemConfig.getEnvironmentConfig().getHttpUserAgent());
    }
    return new UserAgentFilter();
  }

  @Override
  protected RESTSailConnection getConnectionInternal() throws SailException {
    return new RESTSailConnection(this);
  }

  @Override
  protected void initializeInternal() throws SailException {
    super.initializeInternal();
    RESTSailConfig config = this.getConfig();

    // Resolve HTTP header secrets
    resolveHttpHeaderSecrets(config);

    // client Jersey HTTP client with Request Rate Limiter filter if request limit
    // is specified in the config
    var clientBuilder = ClientBuilder.newBuilder();
    if (config.getRequestRateLimit() != null) {
      clientBuilder = clientBuilder.register(new RequestRateLimitFilter(config.getRequestRateLimit()));
    }

    // it is a good practice to always include application user-agent into all
    // requests and somtime it can be even the requirement, e.g nominatim web
    // service from OSM
    clientBuilder = clientBuilder.register(createUserAgentFilter(config, systemConfig));

    // without timeouts a service that accepts connections but does not answer
    // holds the request, and the query running it, indefinitely
    clientBuilder = applyTimeouts(clientBuilder, config);

    // if we have username and password in the config then configure basic auth
    if (config.getUsername() != null && config.getPassword() != null) {
      HttpAuthenticationFeature basicAuthFeature = HttpAuthenticationFeature.basic(config.getUsername(),
          config.getPassword());
      clientBuilder = clientBuilder.register(basicAuthFeature);
    }

    this.client = clientBuilder.build();
  }

  /**
   * Resolve secrets in HTTP headers using the SecretResolver.
   * This method processes unresolved header values that may contain secret
   * placeholders
   * in the format ${secret.key:fallback} and resolves them to actual values.
   * Supports both standalone secrets and secrets embedded within strings.
   *
   * @param config the RESTSailConfig containing unresolved HTTP headers
   */
  private void resolveHttpHeaderSecrets(RESTSailConfig config) {
    Map<String, String> resolvedHeaders = new HashMap<>();

    for (Map.Entry<String, String> entry : config.getUnResolvedHttpHeaders().entrySet()) {
      String headerName = entry.getKey();
      String headerValue = entry.getValue();

      String resolvedValue = SecretsHelper.resolveEmbeddedSecrets(secretResolver.get(), headerValue);
      resolvedHeaders.put(headerName, resolvedValue);
    }

    if (logger.isDebugEnabled()) {
      logger.debug("Resolved {} HTTP header(s). Headers with secrets resolved: {}", resolvedHeaders.size(),
          resolvedHeaders.entrySet().stream()
              .filter(e -> !e.getValue().equals(config.getUnResolvedHttpHeaders().get(e.getKey())))
              .map(Map.Entry::getKey)
              .collect(java.util.stream.Collectors.joining(", ")));
    }

    config.setHttpHeaders(resolvedHeaders);
  }

  protected Client getClient() {
    return client;
  }
}
