package dev.justcallmepratt.ledger.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

/**
 * OAuth2 resource server (JWT) for the {@code secure} profile. Tokens come from an OIDC issuer
 * such as the Keycloak realm in {@code ops/keycloak}; the issuer and audience are configured
 * under {@code spring.security.oauth2.resourceserver.jwt} (see application-secure.yml).
 *
 * <p>Authorisation is by scope: {@code ledger.read} for GET, {@code ledger.write} for POST.
 * Health, info, Prometheus metrics and the API docs stay anonymous (probes and scrapers carry no
 * token; keep the actuator port off the public network). Everything else is denied.
 * A missing or invalid token is 401, a valid token without the scope is 403.
 */
@Configuration
@Profile("secure")
public class ResourceServerSecurityConfig {

    public static final String READ_AUTHORITY = "SCOPE_ledger.read";
    public static final String WRITE_AUTHORITY = "SCOPE_ledger.write";

    @Bean
    public SecurityFilterChain resourceServerFilterChain(HttpSecurity http) throws Exception {
        SecurityConfig.baseline(http)
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/**").hasAuthority(READ_AUTHORITY)
                        .requestMatchers(HttpMethod.POST, "/api/**").hasAuthority(WRITE_AUTHORITY)
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info",
                                "/actuator/prometheus").permitAll()
                        .requestMatchers("/v3/api-docs", "/v3/api-docs/**", "/swagger-ui.html",
                                "/swagger-ui/**").permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()));
        return http.build();
    }
}
