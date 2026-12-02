// Reads each createdAt value (name TAB JSON source, one per line) the way the Java service does and
// writes name TAB json TAB boot TAB plain TAB instantParse, where each result is ok:<instant>,
// ok:null or err:<exception>:
//   boot          the service's UrnMapperResponse read by the JsonMapper that Spring Boot's
//                 JacksonAutoConfiguration builds (what the service's RestTemplate is given);
//   plain         the same, read by JsonMapper.builder().build() (Jackson 3 defaults);
//   instantParse  java.time.Instant.parse on the decoded string ('-' for a non-string value).
// Run with the service's jar on the class path; see run.sh.
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.jackson.autoconfigure.JacksonAutoConfiguration;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import tools.jackson.databind.json.JsonMapper;
import uk.gov.hmcts.cp.client.UrnMapperResponse;

public class InstantCompare {
  public static void main(String[] args) throws Exception {
    JsonMapper plain = JsonMapper.builder().build();
    JsonMapper boot;
    try (var ctx = new AnnotationConfigApplicationContext()) {
      ctx.register(JacksonAutoConfiguration.class);
      ctx.refresh();
      boot = ctx.getBean(JsonMapper.class);
    }
    List<String> out = new ArrayList<>();
    out.add("# java " + System.getProperty("java.runtime.version") + ", jackson-databind "
        + tools.jackson.databind.cfg.PackageVersion.VERSION);
    for (String line : Files.readAllLines(Path.of(args[0]))) {
      if (line.isEmpty() || line.startsWith("#")) continue;
      String[] parts = line.split("\t", 2);
      String json = parts[1];
      String body = "{\"sourceId\":\"X\",\"targetId\":\"6c198796-08bb-4803-b456-fa0c29ca6021\",\"createdAt\":" + json + "}";
      String parse = "-";
      if (json.startsWith("\"")) {
        String text = plain.readValue(json, String.class);
        try {
          parse = "ok:" + Instant.parse(text);
        } catch (RuntimeException e) {
          parse = "err:" + e.getClass().getSimpleName();
        }
      }
      out.add(String.join("\t", parts[0], json, read(boot, body), read(plain, body), parse));
    }
    Files.write(Path.of(args[1]), out);
  }

  static String read(JsonMapper mapper, String body) {
    try {
      return "ok:" + mapper.readValue(body, UrnMapperResponse.class).getCreatedAt();
    } catch (RuntimeException e) {
      return "err:" + e.getClass().getSimpleName();
    }
  }
}
