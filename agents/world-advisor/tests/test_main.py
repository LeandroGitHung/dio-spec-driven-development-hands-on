from fakes import StubMqttClient, StubStructuredChat, StubToolCaller
from world_advisor.main import Settings, build
from world_advisor.models import RecommendationDraft

REPO_ROOT = "/repo"
PAGE = "openwiki/super-mario-world/world-map.md"


def test_build_wires_advisor_to_profile_changed() -> None:
    client = StubMqttClient()
    settings = Settings(world_advisor_root=REPO_ROOT, openrouter_api_key="chave-de-teste")

    _, _, _ = build(
        settings,
        client=client,
        tool_caller=StubToolCaller({}),
        chat=StubStructuredChat(RecommendationDraft(message="dica", wikiPage=PAGE)),
    )

    assert client.subscriptions == [("game/profile_changed", 1)]


def test_build_uses_game_slug_for_client_id_and_retriever_scope(monkeypatch) -> None:
    created: list[StubMqttClient] = []

    def client_factory(callback_api_version, *, client_id):
        client = StubMqttClient(client_id=client_id)
        created.append(client)
        return client

    monkeypatch.setattr("world_advisor.main.mqtt.Client", client_factory)
    sobe_page = "openwiki/sobreviventes/refugio/refugio-final.md"
    tool_caller = StubToolCaller(
        {"openwiki_search": {"results": [{"ref": [f"{sobe_page}#gating"]}]}}
    )
    settings = Settings(
        world_advisor_root=REPO_ROOT,
        world_advisor_game="sobreviventes",
        openrouter_api_key="chave-de-teste",
    )

    bus, _, tool_caller_result = build(
        settings,
        tool_caller=tool_caller,
        chat=StubStructuredChat(RecommendationDraft(message="dica", wikiPage=sobe_page)),
    )

    assert created[0].client_id == "world-advisor-sobreviventes"
    assert created[0].subscriptions == [("game/profile_changed", 1)]
    assert tool_caller_result is tool_caller


def test_settings_loads_env_file_from_agent_directory(monkeypatch, tmp_path) -> None:
    env = tmp_path / ".env"
    env.write_text("WORLD_ADVISOR_MAX_PAGES=7\n", encoding="utf-8")
    monkeypatch.setitem(Settings.model_config, "env_file", env)

    assert Settings().world_advisor_max_pages == 7
