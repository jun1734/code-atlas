# scip-java 시험

Java를 지원 언어로 더하기 전에, scip-java가 세 OS에서 오프라인 빌드로 도는지 본 기록이에요(언어 확장 1단계 티켓 07, [ADR-0002](adr/0002-indexers-may-run-offline-builds.md)). 어댑터와 자동 시험은 만들지 않았어요.

세 OS의 결과는 2026-12-27의 [CI 실행](https://github.com/jun1734/code-atlas/actions/runs/52107304428)(임시 워크플로, 지금은 지움)과 Windows 11 개발 컴퓨터에서 돌린 것이에요.

## 결론

**Java 스펙은 쓸 수 있어요. 다만 `scip-java index`에 맡기는 방식으로는 안 돼요.**

- `scip-java index`(0.14.2)는 Linux에서만 Maven과 Gradle이 모두 됐어요. Windows는 빌드 도구를 띄우지 못하고 합치기(`aggregate`)가 죽어요. macOS의 Maven은 scip-java의 javac 스크립트가 죽어요.
- javac 플러그인은 세 OS에서 돌았어요. 그래서 **세 OS 모두 빌드를 우리가 직접 띄우고, 플러그인이 낸 조각(shard) 파일을 직접 읽는 방식**을 권해요. 조각에서 읽은 문서 경로와 전역 심볼은 세 OS에서, 그리고 Maven과 Gradle에서 같았어요(해시 `d501177ad51e`). scip-java가 안내하는 쓰는 법이 아니라서, 버전을 올릴 때마다 다시 확인해야 해요.
- Java 작업을 시작할 때 먼저 확인할 것:
  - **macOS의 Gradle은 확인하지 못했어요.** 시험의 네트워크 차단 장치(`sandbox-exec`) 안에서는 Gradle이 자기 데몬에 붙지 못해, scip-java까지 가지 않았어요. 안 되면 [ADR-0001](adr/0001-supported-language-requires-precise-layer.md)에 따라 지원 언어가 될 수 없어요.
  - **Linux의 Gradle은 저장소 경로에 빈칸이 있으면 링크로도 피하지 못했어요.** 다른 방법을 정해야 해요.

## 쓴 것

| 부품 | 버전 | 라이선스 |
| --- | --- | --- |
| scip-java | 0.14.2 (2026-11-12, [릴리스](https://github.com/scip-code/scip-java/releases/tag/v0.14.2)의 `scip-java-v0.14.2`, 84.8MB, sha256 `6620a8f2…1586dc`) | Apache-2.0 (저장소의 `LICENSE`) |
| JDK | Temurin 17, 21, 25 | GPL-2.0 with Classpath Exception |
| Maven | 3.9.15(Linux), 3.9.16(Windows), 3.10.3(macOS) | Apache-2.0 |
| Gradle | 9.9.4 | Apache-2.0 |

- scip-java 저장소는 `sourcegraph/scip-java`에서 `scip-code/scip-java`로 옮겼고, Maven 좌표는 `org.scip-code:scip-java`예요.
- scip-java jar 안에 함께 묶인 라이브러리의 라이선스는 하나하나 확인하지 않았어요. 어댑터를 만들 때 확인해요.
- JDK, Maven, Gradle은 사용자가 설치한 것을 써요. code-atlas가 함께 배포하지 않아요.

### 필요한 버전

- JDK: 17 이상이에요. scip-java 문서는 17, 21, 25를 지원하고 11 이하는 지원하지 않는다고 적어요. 플러그인이 돈 것을 본 조합은 Windows의 17·21, Linux의 25, macOS의 21이에요.
  - CI의 Linux 잡은 17·21·25로 나눴지만, 색인 단계에서 `sudo`를 거치며 `JAVA_HOME`이 빠져 세 잡 모두 JDK 25로 돌았어요. **Linux의 17·21 색인은 확인하지 않았어요.**
- 색인 대상의 Java 버전은 따로예요. `maven.compiler.release=8`로 둔 예제도 JDK 21로 컴파일하고 조각이 나왔어요.
- Gradle: 8 이상이에요(0.13.0 릴리스 노트가 8 미만을 뺐어요). 돌려 본 것은 9.9.4뿐이에요.
- Maven: 최소 버전을 문서에서 찾지 못했어요. 돌려 본 것은 위 표의 세 버전이에요.

## 시험 방법

예제는 [`trial/java-scip/`](../trial/java-scip/)에 있어요. 인터페이스 하나, 구현 클래스 하나(오버로드 있음), 테스트 하나이고, 의존성은 `commons-lang3`(main)와 `junit-jupiter-api`(test)예요. 같은 소스를 Maven과 Gradle로 빌드해요.

```sh
# PATH에 JDK 17 이상, mvn, gradle, git, Node 24
node trial/java-scip/run.mjs prefetch <저장소 밖 작업 폴더>   # 네트워크 사용
node trial/java-scip/run.mjs index <같은 폴더>               # 네트워크 없이
```

네트워크는 모든 OS에서 닫힌 프록시로 막았어요. CI의 Linux는 네트워크 네임스페이스(`unshare --net`), macOS는 `sandbox-exec`로 바깥 연결까지 끊었어요.

`index`는 두 방식을 돌려요.

- **auto**: scip-java에 맡겨요.
  - `java -jar scip-java.jar index --output <밖> -- --offline … clean verify -DskipTests` (Maven)
  - `java -jar scip-java.jar index --output <밖> -- --offline … clean scipPrintDependencies scipCompileAll` (Gradle)
- **manual**: jar에서 `scip-plugin.jar`, `gradle-plugin.jar`를 꺼내 빌드를 직접 띄운 뒤 `scip-java aggregate <targetroot>`를 돌려요.
  - Maven: `-Dmaven.compiler.executable=<javac 대신할 스크립트> -Dmaven.compiler.fork=true`. 스크립트는 scip-java의 `custom-javac.sh`처럼 `InjectScipOptions`로 javac 인자를 고쳐 진짜 javac를 불러요(Windows는 `.cmd`).
  - Gradle: scip-java가 만드는 것과 같은 init 스크립트를 경로를 `/`로 적어 만들고 `--init-script`로 줘요.

## 결과

| 확인 | Windows | Linux | macOS |
| --- | --- | --- | --- |
| auto Maven | 실패: `mvn`을 못 띄움 | 성공 | 실패: javac 스크립트 |
| auto Gradle | 실패: `gradle`을 못 띄움 | 성공 | 확인 못 함(차단 장치) |
| manual Maven: 빌드와 조각 | 성공 | 성공 | 성공 |
| manual Gradle: 빌드와 조각 | 성공 | 성공 | 확인 못 함(차단 장치) |
| `aggregate` | 실패 | 성공 | 성공(Maven) |
| 의존성을 받은 뒤 네트워크 없이 빌드 | 됨(닫힌 프록시) | 됨(네트워크 없음) | Maven은 됨 |
| 추적 파일 | 바뀌지 않음 | 바뀌지 않음 | 바뀌지 않음 |
| 빈칸이 든 저장소 경로 | 실패 | 실패 | Maven 실패 |
| 빈칸 경로를 링크로 거치기(manual) | Maven, Gradle 조각 성공 | Maven만 성공 | Maven 성공 |

- 조각은 성공한 manual 실행 어디서나 같았어요: 문서 3개(경로 구분자 `/`), 전역 심볼 9개(`demo/PoliteGreeter#greet(+1).` 꼴, 해시 `d501177ad51e`).
- `aggregate`를 거친 심볼은 앞에 패키지 좌표가 붙고, 빌드 도구에 따라 달라요. Maven은 `scip-java maven maven/demo/demo 1.0 demo/Greeter#`, `maven-publish`가 없는 Gradle은 `scip-java maven . . demo/Greeter#`예요. Linux와 macOS의 Maven은 서로 같았어요.

## macOS

- **auto Maven**: `…/bin/javac: line 38: LAUNCHER_ARGS[@]: unbound variable`. scip-java의 `custom-javac.sh`가 `set -u`에서 빈 배열을 펼쳐요. macOS의 옛 bash(3.2)에서 나는 동작으로 보여요. 직접 만든 `sh` 스크립트를 쓴 manual Maven은 성공했어요.
- **Gradle 전부**: `Could not connect to the Gradle daemon`. 빈 캐시로 돌린 대조군까지 같았고, 차단 장치 밖에서 돌린 미리 받기의 Gradle 빌드는 성공했어요. `sandbox-exec` 설정(바깥 연결은 `localhost`만 허용) 탓으로 보이지만, 차단 없이 색인해 보지는 않았어요.

## Windows에서 띄우기

0.13.1이 Windows 실행기(`.bat`)를 뺐어요([PR #970](https://github.com/scip-code/scip-java/pull/970): "Windows is not supported"). 릴리스 파일 앞에는 `sh` 스크립트가 붙어 있지만 jar라서 `java -jar scip-java-v0.14.2 …`로 뜨고, `--add-exports` 없이도 `index`, `aggregate` 명령이 시작돼요. 문제는 그다음이에요.

1. **Maven, Gradle을 못 띄워요.** `Cannot run program "mvn" … CreateProcess error=2`(`gradle`도 같아요). Java의 `ProcessBuilder`는 `mvn.cmd`, `gradle.bat`을 찾지 않아요. `mvnw`, `gradlew`가 있으면 `sh` 스크립트를 실행하려 해서 역시 안 될 것으로 보여요(코드만 읽었어요. 상류 이슈 [#991](https://github.com/scip-code/scip-java/issues/991)).
2. Maven은 띄워도 javac 대신 `bash` 스크립트를 넘겨요([#1068](https://github.com/scip-code/scip-java/issues/1068), 코드로 확인).
3. Gradle init 스크립트에 경로를 `\` 그대로 넣어요([#992](https://github.com/scip-code/scip-java/issues/992), 코드로 확인).
4. **`aggregate`가 죽어요**(개발 컴퓨터와 CI 러너 모두). `UnsupportedOperationException: 'posix:permissions' not supported as initial attribute`(`ScipWriter.java:20`). 임시 파일을 POSIX 권한으로 만들어서예요. `index`도 마지막에 같은 코드를 타므로, 1–3을 피해도 `index.scip`이 나오지 않아요. 상류 이슈를 "windows"로 찾았을 때 이 오류를 제목으로 한 것은 없었어요.

직접 띄우기(manual)로 1–3은 피할 수 있어요. 4는 피할 수 없어서 조각을 직접 읽어야 해요.

## 조각 직접 읽기

조각은 문서 하나짜리 SCIP `Index`라 이어 붙이면 색인 하나로 읽혀요. 합치기를 거치지 않으면 다음이 빠져요.

- 심볼 앞의 패키지 좌표(Maven group/artifact/version). 저장소 안에서만 묻는 데에는 서술자(`demo/Greeter#`)로 충분해 보여요. 다른 모듈에 같은 정규 이름이 있으면 겹쳐요.
- 재정의의 역방향 관계. 조각에는 정방향(`PoliteGreeter#greet().` → `Greeter#greet().`, implementation)이 들어 있어요.
- 색인의 메타데이터(`projectRoot`, 도구 버전).

## 오프라인

- 의존성을 미리 받는 명령:
  - Maven: `mvn clean verify -DskipTests`(테스트 소스까지 컴파일해요)면 충분했어요.
  - Gradle: `gradle testClasses`면 충분했어요. `gradle build -x test`는 테스트 컴파일 의존성을 받지 않아 색인이 실패해요.
- 색인은 빌드 명령에 `--offline`을 넣어 돌려요. scip-java는 알아서 넣지 않고, `--` 뒤에 빌드 명령 전체를 줘야 해요.
- 의존성이 없을 때의 메시지(어댑터가 안내할 때 써요):
  - Maven: `Cannot access central (…) in offline mode and the artifact … has not been downloaded from it before.`
  - Gradle: `No cached version of … available for offline mode.`
- 차단 확인: `--offline` 없이 빈 저장소로 돌리면 `Connect to 127.0.0.1:9 … Connection refused`로 실패해요. Maven은 JVM의 프록시 속성(`JAVA_TOOL_OPTIONS`)을 따르지 않고 그대로 받아 가서, `settings.xml`의 `<proxies>`로 막아야 했어요.
- Gradle 플러그인은 `settings.gradle`에 저장소 선언이 없으면 프로젝트에 Maven Central과 Maven Local을 더해요(`--offline`이면 나가지 않아요).
- `gradlew`, `mvnw`가 있는 저장소는 wrapper가 배포판을 받으려 할 수 있어요. 시험하지 않았어요.

## 추적 파일과 빌드의 흔적

추적 파일은 어느 실행에서도 바뀌지 않았어요. 추적하지 않는 파일은 생겨요.

- Maven은 `target/`, Gradle은 `build/`와 `.gradle/`을 저장소 안에 만들어요. 예제에는 일부러 `.gitignore`를 두지 않았어요.
- 색인은 `clean`부터 해요. 이미 있던 `target/`, `build/`가 지워지고 다시 만들어져요. 사용 문서에 알려야 해요.
- `--output`을 주지 않으면 저장소 뿌리에 `index.scip`이 생겨요. 조각 위치(`--targetroot`)도 밖으로 돌릴 수 있어요.

## 어댑터를 만들 때 걸리는 것

- **빈칸이 든 경로**: javac는 `-Xplugin:scip -sourceroot:… -targetroot:…`를 빈칸으로 잘라요(`scip-javac: unknown flag 'maven'`). 저장소나 조각 폴더 경로에 빈칸이 있으면 세 OS 모두 컴파일이 실패해요. 조각 폴더는 빈칸 없는 곳에 둬요. 저장소는 빈칸 없는 링크를 거쳐 빌드하면 Maven(세 OS)과 Windows의 Gradle(junction, 관리자 권한 필요 없음)은 되고 조각도 같았어요. Linux의 Gradle은 링크를 풀어 실제 경로를 `-sourceroot`로 넘겨서 실패해요.
- javac의 `@argfile`은 따옴표 안의 `\`를 탈출 문자로 읽어요. 플러그인에 주는 경로는 `/`로 적어요([#1067](https://github.com/scip-code/scip-java/issues/1067)).
- 증분 컴파일을 끄고 `clean`해야 모든 파일의 조각이 나와요.

## 시험하지 않은 것

여러 모듈, `mvnw`/`gradlew`, Kotlin, Android, Bazel, 주석 처리기(Lombok 등), 생성된 소스, 큰 저장소의 시간과 크기, Linux의 JDK 17·21 색인, macOS의 Gradle 색인.
