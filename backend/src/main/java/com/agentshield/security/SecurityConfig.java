package com.agentshield.security;

import com.agentshield.operator.OperatorRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;

/**
 * Spring Security configuration: three filter chains.
 *
 * 1. Gateway (/api/v1/gateway/**): agent API key, ROLE_AGENT. Stateless. Unchanged by Phase L1.
 * 2. Console (/api/v1/agents|tools|permissions|reviews|audit|policies|operators|admin-audit|alerts|auth/**): either
 *    a. the break-glass X-Admin-API-Key header, exactly as before Phase L1 (ROLE_ADMIN, no session, no CSRF), or
 *    b. an operator session (server-side HttpSession cookie) created by POST /api/v1/auth/login, with the
 *       operator's role (ROLE_ADMIN | ROLE_REVIEWER | ROLE_VIEWER).
 *    When the admin-key header is present it is the only credential considered: a wrong key is a 401 even if the
 *    browser also sends a valid session cookie.
 * 3. Default: health/info and error dispatch are public; everything else is denied.
 *
 * Role rules (enforced here, the console only mirrors them):
 *   VIEWER   = every GET;  REVIEWER = VIEWER + POST /reviews/{id}/start|approve|reject;
 *   ADMIN    = everything (agents, tools, grants, policies incl. dry-run, operators, admin audit log, alert channels).
 *
 * CSRF (cookie-to-header: XSRF-TOKEN cookie, X-XSRF-TOKEN header) is required on unsafe methods for any request
 * that has a session and for every /api/v1/auth/** call (login CSRF). It is not required with the admin-key header:
 * that header is never sent by a browser cross-site, and a request carrying it never falls back to the cookie. A
 * request with neither a session nor the header is not CSRF-checked and simply gets 401, as before.
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    static final String[] CONSOLE_PATHS = {
            "/api/v1/agents/**", "/api/v1/tools/**", "/api/v1/permissions/**", "/api/v1/reviews/**",
            "/api/v1/audit/**", "/api/v1/policies", "/api/v1/policies/**",
            "/api/v1/operators", "/api/v1/operators/**", "/api/v1/admin-audit", "/api/v1/admin-audit/**",
            "/api/v1/alerts", "/api/v1/alerts/**", "/api/v1/auth/**"};

    private static final String AUTH_PREFIX = "/api/v1/auth/";

    @Bean
    @Order(1)
    public SecurityFilterChain gatewaySecurityFilterChain(HttpSecurity http,
                                                          AgentApiKeyAuthenticator authenticator,
                                                          ObjectMapper objectMapper) throws Exception {
        ApiKeyAuthenticationEntryPoint entryPoint =
                new ApiKeyAuthenticationEntryPoint(objectMapper, "Bearer realm=\"agentshield-gateway\"");

        return statelessApi(http)
                .securityMatcher("/api/v1/gateway/**")
                .authorizeHttpRequests(auth -> auth.anyRequest().hasRole("AGENT"))
                .addFilterBefore(new AgentApiKeyAuthenticationFilter(authenticator, entryPoint),
                        AnonymousAuthenticationFilter.class)
                .exceptionHandling(ex -> ex.authenticationEntryPoint(entryPoint))
                .build();
    }

    /** Where operator sessions keep their SecurityContext. Shared with AuthController, which saves it on login. */
    @Bean
    public SecurityContextRepository operatorSecurityContextRepository() {
        HttpSessionSecurityContextRepository repository = new HttpSessionSecurityContextRepository();
        // Writes only into a session that already exists. AuthService.login is the only place a session is created.
        repository.setAllowSessionCreation(false);
        return repository;
    }

    /** XSRF-TOKEN cookie (readable by the console's script, by design), SameSite=Strict, Secure on HTTPS. */
    @Bean
    public CsrfTokenRepository csrfTokenRepository() {
        CookieCsrfTokenRepository repository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        repository.setCookiePath("/");
        repository.setCookieCustomizer(cookie -> cookie.sameSite("Strict"));
        return repository;
    }

    @Bean
    @Order(2)
    public SecurityFilterChain consoleSecurityFilterChain(HttpSecurity http,
                                                          ObjectMapper objectMapper,
                                                          OperatorRepository operatorRepository,
                                                          SecurityContextRepository operatorSecurityContextRepository,
                                                          CsrfTokenRepository csrfTokenRepository,
                                                          @Value("${agentshield.security.admin-api-key:}") String adminApiKey)
            throws Exception {
        ApiKeyAuthenticationEntryPoint entryPoint =
                new ApiKeyAuthenticationEntryPoint(objectMapper, "ApiKey realm=\"agentshield-admin\"");

        return http
                .securityMatcher(CONSOLE_PATHS)
                .csrf(csrf -> csrf
                        .csrfTokenRepository(csrfTokenRepository)
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                        .requireCsrfProtectionMatcher(SecurityConfig::requiresCsrf))
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                // Sessions are created only by AuthService.login (which also handles session fixation), never implicitly.
                // Spring's SessionManagementFilter is disabled: it would save the admin-key authentication into a new
                // session on every script request.
                .sessionManagement(AbstractHttpConfigurer::disable)
                .securityContext(context -> context.securityContextRepository(operatorSecurityContextRepository))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/login", "/api/v1/auth/setup").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/setup-status", "/api/v1/auth/csrf").permitAll()
                        .requestMatchers("/api/v1/auth/**").authenticated()
                        .requestMatchers("/api/v1/operators", "/api/v1/operators/**",
                                "/api/v1/admin-audit", "/api/v1/admin-audit/**",
                                "/api/v1/alerts", "/api/v1/alerts/**").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/v1/reviews/*/start", "/api/v1/reviews/*/approve",
                                "/api/v1/reviews/*/reject").hasAnyRole("REVIEWER", "ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/v1/**").hasAnyRole("VIEWER", "REVIEWER", "ADMIN")
                        .anyRequest().hasRole("ADMIN"))
                .addFilterBefore(new AdminApiKeyAuthenticationFilter(adminApiKey, entryPoint),
                        AnonymousAuthenticationFilter.class)
                .addFilterBefore(new OperatorSessionFilter(operatorRepository, operatorSecurityContextRepository),
                        AnonymousAuthenticationFilter.class)
                .addFilterAfter(new CsrfCookieFilter(), CsrfFilter.class)
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint(entryPoint)
                        .accessDeniedHandler(new JsonAccessDeniedHandler(objectMapper)))
                .build();
    }

    /** See the class comment. Safe methods (GET, HEAD, OPTIONS, TRACE) never need a token. */
    static boolean requiresCsrf(HttpServletRequest request) {
        if (!CsrfFilter.DEFAULT_CSRF_MATCHER.matches(request)) {
            return false;
        }
        if (request.getHeader(AdminApiKeyAuthenticationFilter.HEADER) != null) {
            return false;
        }
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return path.startsWith(AUTH_PREFIX) || request.getSession(false) != null;
    }

    @Bean
    @Order(3)
    public SecurityFilterChain defaultSecurityFilterChain(HttpSecurity http) throws Exception {
        return statelessApi(http)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info", "/error")
                        .permitAll()
                        .anyRequest().denyAll())
                .exceptionHandling(ex -> ex.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .build();
    }

    private HttpSecurity statelessApi(HttpSecurity http) throws Exception {
        return http
                .csrf(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS));
    }
}
